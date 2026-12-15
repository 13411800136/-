import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { errors } from '../../common/errors.js';
import { createAuthenticate, requireAdmin } from '../../common/auth.js';
import { ok } from '../../common/http.js';
import { nowIso } from '../../common/time.js';
import { idParam, validate } from '../../common/validation.js';
import type { AppContext } from '../../common/types.js';
import { generateDueSoonNotifications } from './reminders.js';

export async function registerNotificationRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const admin = { preHandler: [authenticate, requireAdmin] };

  app.get('/notifications', admin, async (request, reply) => {
    const query = validate(
      z.object({
        unreadOnly: z.enum(['0', '1']).optional(),
        category: z.enum(['BUSINESS', 'DUE', 'SYSTEM']).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50)
      }),
      request.query
    );
    const actor = request.auth!.user;
    generateDueSoonNotifications(db);
    const rows = db.all<{
      id: string;
      event_type: string;
      category: string | null;
      title: string;
      body: string;
      resource_type: string;
      resource_id: string;
      read_at: string | null;
      created_at: string;
    }>(
      `SELECT id, event_type, category, title, body, resource_type, resource_id, read_at, created_at
       FROM notifications WHERE recipient_id = ? AND deleted_at IS NULL
         ${query.unreadOnly === '1' ? 'AND read_at IS NULL' : ''}
         ${query.category ? 'AND category = ?' : ''}
       ORDER BY created_at DESC LIMIT ?`,
      actor.id,
      ...(query.category ? [query.category] : []),
      query.limit
    );
    const unread = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND read_at IS NULL AND deleted_at IS NULL',
      actor.id
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        eventType: row.event_type,
        category: row.category ?? 'SYSTEM',
        title: row.title,
        body: row.body,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        read: row.read_at !== null,
        readAt: row.read_at,
        createdAt: row.created_at
      })),
      unreadCount: unread?.count ?? 0,
      // 分类计数供前端筛选行显示未读数
      categoryCounts: db.all<{ category: string; count: number }>(
        `SELECT COALESCE(category, 'SYSTEM') AS category, COUNT(*) AS count
         FROM notifications
         WHERE recipient_id = ? AND deleted_at IS NULL AND read_at IS NULL
         GROUP BY COALESCE(category, 'SYSTEM')`,
        actor.id
      )
    });
  });

  app.get('/notifications/unread-count', admin, async (request, reply) => {
    generateDueSoonNotifications(db);
    const row = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND read_at IS NULL AND deleted_at IS NULL',
      request.auth!.user.id
    );
    return ok(reply, request, { unreadCount: row?.count ?? 0 });
  });

  app.post('/notifications/:id/read', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const actor = request.auth!.user;
    const notification = db.get<{ id: string; recipient_id: string; read_at: string | null }>(
      'SELECT id, recipient_id, read_at FROM notifications WHERE id = ?',
      id
    );
    if (!notification) throw errors.notFound('通知不存在');
    if (notification.recipient_id !== actor.id) throw errors.forbidden('不能操作其他人的通知');
    if (!notification.read_at) {
      db.run('UPDATE notifications SET read_at = ? WHERE id = ? AND recipient_id = ?', nowIso(), id, actor.id);
    }
    const unread = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND read_at IS NULL AND deleted_at IS NULL',
      actor.id
    );
    return ok(reply, request, { id, read: true, unreadCount: unread?.count ?? 0 });
  });

  app.delete('/notifications/:id', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const actor = request.auth!.user;
    const notification = db.get<{ id: string; recipient_id: string }>(
      'SELECT id, recipient_id FROM notifications WHERE id = ?',
      id
    );
    if (!notification) throw errors.notFound('通知不存在');
    if (notification.recipient_id !== actor.id) throw errors.forbidden('不能删除其他人的通知');
    db.run(
      'UPDATE notifications SET deleted_at = ? WHERE id = ? AND recipient_id = ? AND deleted_at IS NULL',
      nowIso(),
      id,
      actor.id
    );
    const unread = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND read_at IS NULL AND deleted_at IS NULL',
      actor.id
    );
    return ok(reply, request, { id, deleted: true, unreadCount: unread?.count ?? 0 });
  });

  app.post('/notifications/clear-read', admin, async (request, reply) => {
    const actor = request.auth!.user;
    const result = db.run(
      'UPDATE notifications SET deleted_at = ? WHERE recipient_id = ? AND read_at IS NOT NULL AND deleted_at IS NULL',
      nowIso(),
      actor.id
    );
    const unread = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND read_at IS NULL AND deleted_at IS NULL',
      actor.id
    );
    return ok(reply, request, {
      deleted: Number(result.changes),
      unreadCount: unread?.count ?? 0
    });
  });


  app.post('/notifications/batch', admin, async (request, reply) => {
    const input = validate(
      z.object({
        ids: z
          .array(z.string().min(1))
          .min(1, '请至少选择一条通知')
          .max(100, '单次最多处理 100 条通知')
          .refine((ids) => new Set(ids).size === ids.length, '通知不能重复选择'),
        action: z.enum(['delete', 'read'])
      }),
      request.body
    );
    const actor = request.auth!.user;
    const now = nowIso();
    const placeholders = input.ids.map(() => '?').join(', ');
    let changed = 0;
    db.tx(() => {
      if (input.action === 'delete') {
        const result = db.run(
          `UPDATE notifications SET deleted_at = ?
           WHERE recipient_id = ? AND deleted_at IS NULL AND id IN (${placeholders})`,
          now,
          actor.id,
          ...input.ids
        );
        changed = Number(result.changes);
      } else {
        const result = db.run(
          `UPDATE notifications SET read_at = ?
           WHERE recipient_id = ? AND deleted_at IS NULL AND read_at IS NULL AND id IN (${placeholders})`,
          now,
          actor.id,
          ...input.ids
        );
        changed = Number(result.changes);
      }
    });
    const unread = db.get<{ count: number }>(
      'SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND read_at IS NULL AND deleted_at IS NULL',
      actor.id
    );
    return ok(reply, request, {
      action: input.action,
      requested: input.ids.length,
      changed,
      unreadCount: unread?.count ?? 0
    });
  });

  app.post('/notifications/mark-all-read', admin, async (request, reply) => {
    const actor = request.auth!.user;
    const updated = db.run(
      'UPDATE notifications SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL AND deleted_at IS NULL',
      nowIso(),
      actor.id
    );
    return ok(reply, request, {
      updated: Number(updated.changes),
      unreadCount: 0
    });
  });
}
