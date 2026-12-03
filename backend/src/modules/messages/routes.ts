import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { newId } from '../../common/crypto.js';
import { errors } from '../../common/errors.js';
import { writeAudit } from '../../common/audit.js';
import { createAuthenticate } from '../../common/auth.js';
import { ok } from '../../common/http.js';
import { requireIdempotencyKey, runIdempotent } from '../../common/idempotency.js';
import { nowIso } from '../../common/time.js';
import { idParam, requiredText, validate } from '../../common/validation.js';
import type { AppContext, AuthUser, Role } from '../../common/types.js';

const sendSchema = z.object({
  recipientId: z.string().min(1, '请选择接收人'),
  body: requiredText(1000, '消息内容'),
  orderId: z.string().min(1).nullable().optional()
});

/** 会话路由的 :userId 与现有 :id 参数同一约束，复用 idParam 的字符串校验。 */
const conversationParams = z.object({ userId: idParam.shape.id });

interface MessageRow {
  id: string;
  sender_id: string;
  sender_name: string;
  sender_role: Role;
  recipient_id: string;
  recipient_name: string;
  recipient_role: Role;
  order_id: string | null;
  order_no: string | null;
  body: string;
  read_at: string | null;
  created_at: string;
}

function serializeMessage(row: MessageRow) {
  return {
    id: row.id,
    sender: { id: row.sender_id, name: row.sender_name, role: row.sender_role },
    recipient: { id: row.recipient_id, name: row.recipient_name, role: row.recipient_role },
    order: row.order_id ? { id: row.order_id, orderNo: row.order_no } : null,
    body: row.body,
    read: row.read_at !== null,
    readAt: row.read_at,
    createdAt: row.created_at
  };
}

interface EmployeeRow {
  id: string;
  display_name: string;
  role: Role;
  department_name: string | null;
}

/** 会话摘要：员工 + 双方最后一条消息 + 对方发给我的未读数。 */
interface ConversationSummaryRow extends EmployeeRow {
  last_message_id: string | null;
  last_body: string | null;
  last_created_at: string | null;
  last_mine: number | null;
  last_read_at: string | null;
  unread_count: number;
}

function serializeEmployee(row: EmployeeRow) {
  return {
    id: row.id,
    displayName: row.display_name,
    role: row.role,
    departmentName: row.department_name
  };
}

function serializeConversationSummary(row: ConversationSummaryRow) {
  return {
    user: serializeEmployee(row),
    lastMessage: row.last_message_id
      ? {
          id: row.last_message_id,
          body: row.last_body ?? '',
          createdAt: row.last_created_at ?? '',
          mine: row.last_mine === 1,
          read: row.last_read_at !== null
        }
      : null,
    unreadCount: row.unread_count
  };
}

function findActiveEmployee(db: AppContext['db'], userId: string): EmployeeRow | undefined {
  return db.get<EmployeeRow>(
    `SELECT u.id, u.display_name, u.role, d.name AS department_name
     FROM users u LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.id = ? AND u.active = 1`,
    userId
  );
}

/**
 * 一条聚合查询得到“每个其他启用员工”的最后一条消息与未读数，避免按员工逐条查询。
 * 全部 6 个占位参数都是当前用户 id。
 */
const CONVERSATIONS_SQL = `WITH scoped AS (
    SELECT
      CASE WHEN m.sender_id = ? THEN m.recipient_id ELSE m.sender_id END AS partner_id,
      m.id AS message_id,
      m.body AS body,
      m.created_at AS created_at,
      CASE WHEN m.sender_id = ? THEN 1 ELSE 0 END AS mine,
      m.read_at AS read_at
    FROM internal_messages m
    WHERE m.sender_id = ? OR m.recipient_id = ?
  ),
  ranked AS (
    SELECT partner_id, message_id, body, created_at, mine, read_at,
           ROW_NUMBER() OVER (
             PARTITION BY partner_id
             ORDER BY created_at DESC, message_id DESC
           ) AS rn
    FROM scoped
  ),
  last_message AS (
    SELECT partner_id, message_id, body, created_at, mine, read_at
    FROM ranked
    WHERE rn = 1
  ),
  unread AS (
    SELECT sender_id AS partner_id, COUNT(*) AS unread_count
    FROM internal_messages
    WHERE recipient_id = ? AND read_at IS NULL
    GROUP BY sender_id
  )
  SELECT u.id, u.display_name, u.role, d.name AS department_name,
         last_message.message_id AS last_message_id,
         last_message.body AS last_body,
         last_message.created_at AS last_created_at,
         last_message.mine AS last_mine,
         last_message.read_at AS last_read_at,
         COALESCE(unread.unread_count, 0) AS unread_count
  FROM users u
  LEFT JOIN departments d ON d.id = u.department_id
  LEFT JOIN last_message ON last_message.partner_id = u.id
  LEFT JOIN unread ON unread.partner_id = u.id
  WHERE u.active = 1 AND u.id <> ?
  ORDER BY CASE WHEN last_message.message_id IS NULL THEN 1 ELSE 0 END,
           last_message.created_at DESC,
           last_message.message_id DESC,
           u.display_name,
           u.id`;

const THREAD_UNREAD_SQL =
  'SELECT COUNT(*) AS count FROM internal_messages WHERE recipient_id = ? AND sender_id = ? AND read_at IS NULL';

/** 现场角色只能把消息关联到自己职责范围内的订单；管理员不限制。 */
function canReferenceOrder(db: AppContext['db'], user: AuthUser, orderId: string): boolean {
  if (user.role === 'ADMIN') return true;
  const order = db.get<{ status: string }>('SELECT status FROM orders WHERE id = ?', orderId);
  if (!order) return false;
  if (user.role === 'PRODUCTION') {
    const task = db.get<{ id: string }>(
      'SELECT id FROM production_orders WHERE order_id = ? AND department_id = ? LIMIT 1',
      orderId,
      user.departmentId
    );
    return Boolean(task);
  }
  if (user.role === 'LOGISTICS') {
    return ['PURCHASING', 'SHIPPING', 'COMPLETED'].includes(order.status);
  }
  if (user.role === 'QC') {
    return ['PENDING_QC', 'QC_DONE', 'PACKING', 'SHIPPING', 'COMPLETED'].includes(order.status);
  }
  if (user.role === 'PACKING') {
    return ['PACKING', 'SHIPPING', 'COMPLETED'].includes(order.status);
  }
  return false;
}

export async function registerMessageRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const auth = { preHandler: [authenticate] };

  app.get('/messages/recipients', auth, async (request, reply) => {
    const actor = request.auth!.user;
    const rows = db.all<{
      id: string;
      display_name: string;
      role: Role;
      department_name: string | null;
    }>(
      `SELECT u.id, u.display_name, u.role, d.name AS department_name
       FROM users u LEFT JOIN departments d ON d.id = u.department_id
       WHERE u.active = 1 AND u.id <> ?
       ORDER BY CASE u.role WHEN 'ADMIN' THEN 0 WHEN 'LOGISTICS' THEN 1 WHEN 'PRODUCTION' THEN 2 WHEN 'QC' THEN 3 ELSE 4 END,
                u.display_name`,
      actor.id
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        displayName: row.display_name,
        role: row.role,
        departmentName: row.department_name
      }))
    });
  });

  app.get('/messages/unread-count', auth, async (request, reply) => {
    const row = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM internal_messages WHERE recipient_id = ? AND read_at IS NULL',
      request.auth!.user.id
    );
    return ok(reply, request, { unreadCount: row?.count ?? 0 });
  });

  app.get('/messages/inbox', auth, async (request, reply) => {
    const actor = request.auth!.user;
    const rows = db.all<MessageRow>(
      `SELECT m.id, m.sender_id, s.display_name AS sender_name, s.role AS sender_role,
              m.recipient_id, r.display_name AS recipient_name, r.role AS recipient_role,
              m.order_id, o.order_no, m.body, m.read_at, m.created_at
       FROM internal_messages m
       JOIN users s ON s.id = m.sender_id
       JOIN users r ON r.id = m.recipient_id
       LEFT JOIN orders o ON o.id = m.order_id
       WHERE m.recipient_id = ?
       ORDER BY m.created_at DESC, m.id DESC LIMIT 100`,
      actor.id
    );
    const unread = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM internal_messages WHERE recipient_id = ? AND read_at IS NULL',
      actor.id
    );
    return ok(reply, request, {
      items: rows.map(serializeMessage),
      unreadCount: unread?.count ?? 0
    });
  });

  app.get('/messages/sent', auth, async (request, reply) => {
    const actor = request.auth!.user;
    const rows = db.all<MessageRow>(
      `SELECT m.id, m.sender_id, s.display_name AS sender_name, s.role AS sender_role,
              m.recipient_id, r.display_name AS recipient_name, r.role AS recipient_role,
              m.order_id, o.order_no, m.body, m.read_at, m.created_at
       FROM internal_messages m
       JOIN users s ON s.id = m.sender_id
       JOIN users r ON r.id = m.recipient_id
       LEFT JOIN orders o ON o.id = m.order_id
       WHERE m.sender_id = ?
       ORDER BY m.created_at DESC, m.id DESC LIMIT 100`,
      actor.id
    );
    return ok(reply, request, { items: rows.map(serializeMessage) });
  });

  app.post('/messages', auth, async (request, reply) => {
    const key = requireIdempotencyKey(request);
    const input = validate(sendSchema, request.body);
    const actor = request.auth!.user;
    const recipient = db.get<{ id: string; display_name: string; active: number }>(
      'SELECT id, display_name, active FROM users WHERE id = ?',
      input.recipientId
    );
    if (!recipient || recipient.active !== 1) {
      throw errors.validation('接收人不存在或已停用', [{ path: 'recipientId', message: '请选择启用中的接收人' }]);
    }
    if (recipient.id === actor.id) throw errors.validation('不能给自己发消息');
    if (input.orderId && !canReferenceOrder(db, actor, input.orderId)) {
      throw errors.notFoundOrForbidden('关联订单不存在或不在当前职责范围');
    }

    const result = runIdempotent(
      db,
      {
        actorId: actor.id,
        operation: 'message.send',
        key,
        payload: { recipientId: input.recipientId, body: input.body, orderId: input.orderId ?? null }
      },
      () => {
        const id = newId();
        db.run(
          `INSERT INTO internal_messages(id, sender_id, recipient_id, order_id, body, read_at, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?)`,
          id,
          actor.id,
          input.recipientId,
          input.orderId ?? null,
          input.body,
          nowIso()
        );
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: 'MESSAGE_SEND',
          resourceType: 'INTERNAL_MESSAGE',
          resourceId: id,
          result: 'SUCCESS',
          after: { recipientId: input.recipientId, orderId: input.orderId ?? null }
        });
        return { data: { id, recipientName: recipient.display_name }, status: 201, businessId: id };
      }
    );
    reply.header('Idempotent-Replayed', String(result.replayed));
    return ok(reply, request, result.data, result.replayed ? 200 : result.status);
  });

  app.post('/messages/:id/read', auth, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const actor = request.auth!.user;
    const message = db.get<{ id: string; recipient_id: string; read_at: string | null }>(
      'SELECT id, recipient_id, read_at FROM internal_messages WHERE id = ?',
      id
    );
    if (!message) throw errors.notFound('消息不存在');
    if (message.recipient_id !== actor.id) throw errors.forbidden('只能操作发给自己的消息');
    if (!message.read_at) {
      db.run('UPDATE internal_messages SET read_at = ? WHERE id = ? AND recipient_id = ?', nowIso(), id, actor.id);
    }
    const unread = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM internal_messages WHERE recipient_id = ? AND read_at IS NULL',
      actor.id
    );
    return ok(reply, request, { id, read: true, unreadCount: unread?.count ?? 0 });
  });

  /** 会话列表：当前用户与每一个其他启用员工，包含还没有消息的同事。 */
  app.get('/messages/conversations', auth, async (request, reply) => {
    const actor = request.auth!.user;
    const rows = db.all<ConversationSummaryRow>(
      CONVERSATIONS_SQL,
      actor.id,
      actor.id,
      actor.id,
      actor.id,
      actor.id,
      actor.id
    );
    return ok(reply, request, { items: rows.map(serializeConversationSummary) });
  });

  /** 与指定员工的双向会话：按时间升序最多返回 200 条。 */
  app.get('/messages/conversations/:userId', auth, async (request, reply) => {
    const actor = request.auth!.user;
    const { userId } = validate(conversationParams, request.params);
    const target = findActiveEmployee(db, userId);
    if (!target) throw errors.notFound('员工不存在');
    if (target.id === actor.id) throw errors.validation('不能与自己发起会话');
    const messages = db.all<MessageRow>(
      `SELECT m.id, m.sender_id, s.display_name AS sender_name, s.role AS sender_role,
              m.recipient_id, r.display_name AS recipient_name, r.role AS recipient_role,
              m.order_id, o.order_no, m.body, m.read_at, m.created_at
       FROM internal_messages m
       JOIN users s ON s.id = m.sender_id
       JOIN users r ON r.id = m.recipient_id
       LEFT JOIN orders o ON o.id = m.order_id
       WHERE (m.sender_id = ? AND m.recipient_id = ?) OR (m.sender_id = ? AND m.recipient_id = ?)
       ORDER BY m.created_at ASC, m.id ASC LIMIT 200`,
      actor.id,
      userId,
      userId,
      actor.id
    );
    const unread = db.get<{ count: number }>(THREAD_UNREAD_SQL, actor.id, userId);
    return ok(reply, request, {
      user: serializeEmployee(target),
      messages: messages.map(serializeMessage),
      unreadCount: unread?.count ?? 0
    });
  });

  /** 会话已读：把对方发给我的未读消息全部标记为已读（幂等，无需幂等键）。 */
  app.post('/messages/conversations/:userId/read', auth, async (request, reply) => {
    const actor = request.auth!.user;
    const { userId } = validate(conversationParams, request.params);
    const target = findActiveEmployee(db, userId);
    if (!target) throw errors.notFound('员工不存在');
    if (target.id === actor.id) throw errors.validation('不能与自己发起会话');
    const result = db.run(
      'UPDATE internal_messages SET read_at = ? WHERE recipient_id = ? AND sender_id = ? AND read_at IS NULL',
      nowIso(),
      actor.id,
      userId
    );
    const unread = db.get<{ count: number }>(THREAD_UNREAD_SQL, actor.id, userId);
    return ok(reply, request, {
      updated: Number(result.changes),
      unreadCount: unread?.count ?? 0
    });
  });
}
