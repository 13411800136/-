import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { newId } from '../../common/crypto.js';
import { errors } from '../../common/errors.js';
import { addTimeline, notifyAdmins } from '../../common/events.js';
import { writeAudit } from '../../common/audit.js';
import { createAuthenticate, requireAdmin, requireRole } from '../../common/auth.js';
import { ok } from '../../common/http.js';
import { requireIdempotencyKey, runIdempotent } from '../../common/idempotency.js';
import { nowIso } from '../../common/time.js';
import { idParam, nonNegativeInt, positiveInt, shortText, validate } from '../../common/validation.js';
import type { AppContext, AuthUser } from '../../common/types.js';
import {
  assertOrderActive,
  assertOrderStatus,
  getOrderOrThrow,
  getProductions,
  getQcRecords,
  getSingleItemOrThrow
} from '../orders/service.js';

const qcRecordSchema = z.object({
  inspectedQuantity: positiveInt,
  qualifiedQuantity: nonNegativeInt,
  unqualifiedQuantity: nonNegativeInt,
  note: shortText(200, '备注').default('')
});

const decisionSchema = z.object({
  decision: z.enum(['PASS', 'REWORK', 'SCRAP']),
  note: shortText(200, '备注').default('')
});

/** F（R09）混合处置：不合格部分按数量拆成返工与报废，合格部分直接放行。 */
const mixedDispositionSchema = z.object({
  reworkQuantity: nonNegativeInt,
  scrapQuantity: nonNegativeInt,
  note: shortText(200, '备注').default('')
});

/** 不合格率阈值：超过 20% 时标记并升级提醒。 */
const QUALITY_THRESHOLD = 0.2;

interface QcQueueRow {
  production_order_id: string;
  order_id: string;
  order_no: string;
  product_name: string;
  spec: string;
  task_quantity: number;
  produced_qty: number;
  process_name: string;
  department_name: string;
  due_date: string;
}

export async function registerQcRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const admin = { preHandler: [authenticate, requireAdmin] };
  const qcRole = { preHandler: [authenticate, requireRole('QC')] };
  const qcDispatch = { preHandler: [authenticate, requireRole('ADMIN', 'QC', 'PRODUCTION')] };
  const qcDecision = { preHandler: [authenticate, requireRole('ADMIN', 'QC')] };

  app.post('/orders/:id/dispatch-qc', qcDispatch, async (request, reply) => {
    const { id: orderId } = validate(idParam, request.params);
    const key = requireIdempotencyKey(request);
    const actor = request.auth!.user;

    const result = runIdempotent(
      db,
      { actorId: actor.id, operation: 'qc.dispatch', key, payload: { orderId } },
      () => {
        const order = getOrderOrThrow(db, orderId);
        assertOrderStatus(order, ['IN_PRODUCTION'], '只有生产中的订单可以下发质检');
        const productions = getProductions(db, orderId);
        if (productions.length === 0) throw errors.invalidState('订单没有生产任务，不能下发质检');
        const item = getSingleItemOrThrow(db, orderId);
        const assigned = productions.reduce((sum, task) => sum + task.quantity, 0);
        if (assigned < item.quantity) {
          throw errors.invalidState('生产任务总量尚未覆盖订单应交数量，不能下发质检', {
            ordered: item.quantity,
            assigned
          });
        }
        const incomplete = productions.filter((task) => task.producedQty < task.quantity);
        if (incomplete.length > 0) {
          throw errors.invalidState('生产任务尚未全部完成，不能下发质检', {
            pending: incomplete.map((task) => ({ id: task.id, produced: task.producedQty, quantity: task.quantity }))
          });
        }
        const pendingDecision = getQcRecords(db, orderId).filter(
          (record) => record.decision === null && record.mixed_disposition !== 1
        );
        if (pendingDecision.length > 0) {
          throw errors.conflict('上一轮质检还有未处置记录，请管理员先处置后再下发复检');
        }
        const alreadyInspected = new Set(
          getQcRecords(db, orderId).map((record) => record.production_order_id)
        );
        const unInspected = productions.filter((task) => !alreadyInspected.has(task.id));
        if (unInspected.length === 0) {
          throw errors.conflict('当前所有生产任务都已录入质检结果，没有可下发复检的任务');
        }
        db.run('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', 'PENDING_QC', nowIso(), orderId);
        addTimeline(db, {
          orderId,
          eventType: 'QC_DISPATCHED',
          actor,
          resourceType: 'ORDER',
          resourceId: orderId,
          payload: {
            productionOrderIds: productions.map((task) => task.id),
            reinspection: alreadyInspected.size > 0
          }
        });
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: 'QC_DISPATCH',
          resourceType: 'ORDER',
          resourceId: orderId,
          result: 'SUCCESS',
          before: { status: order.status },
          after: { status: 'PENDING_QC' }
        });
        return { data: { orderId, status: 'PENDING_QC' }, businessId: orderId };
      }
    );
    reply.header('Idempotent-Replayed', String(result.replayed));
    return ok(reply, request, result.data, result.replayed ? 200 : result.status);
  });

  /** 部门自助推进：生产全部完成后，质检队列自动接收，无需管理员再点“下发质检”。 */
  function autoPullQcQueue(actor: AuthUser): void {
    const candidates = db.all<{
      order_id: string;
      item_qty: number;
      assigned: number;
      incomplete: number;
      pending_decision: number;
    }>(
      `SELECT o.id AS order_id, oi.quantity AS item_qty,
              (SELECT COALESCE(SUM(p.quantity), 0) FROM production_orders p WHERE p.order_id = o.id) AS assigned,
              (SELECT COUNT(*) FROM production_orders p WHERE p.order_id = o.id
                 AND p.quantity > (SELECT COALESCE(SUM(f.quantity), 0) FROM production_feedbacks f
                                   WHERE f.production_order_id = p.id)) AS incomplete,
              (SELECT COUNT(*) FROM qc_records q
                 JOIN production_orders p2 ON p2.id = q.production_order_id
                WHERE p2.order_id = o.id AND q.decision IS NULL AND q.mixed_disposition = 0) AS pending_decision
       FROM orders o JOIN order_items oi ON oi.order_id = o.id
       WHERE o.status = 'IN_PRODUCTION' AND o.cancelled_at IS NULL AND o.deleted_at IS NULL`
    );
    for (const row of candidates) {
      if (row.assigned < row.item_qty || row.incomplete > 0 || row.pending_decision > 0) continue;
      const updated = db.run(
        'UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?',
        'PENDING_QC',
        nowIso(),
        row.order_id,
        'IN_PRODUCTION'
      );
      if (Number(updated.changes) !== 1) continue;
      addTimeline(db, {
        orderId: row.order_id,
        eventType: 'QC_DISPATCHED',
        actor,
        resourceType: 'ORDER',
        resourceId: row.order_id,
        payload: { auto: true, reason: '生产任务全部完成，质检队列自动接收' }
      });
    }
  }

  app.get('/tablet/qc/queue', qcRole, async (request, reply) => {
    autoPullQcQueue(request.auth!.user);
    const rows = db.all<QcQueueRow>(
      `SELECT p.id AS production_order_id, o.id AS order_id, o.order_no, oi.product_name, oi.spec,
              p.quantity AS task_quantity, p.process_name, d.name AS department_name, o.due_date,
              (SELECT COALESCE(SUM(f.quantity), 0) FROM production_feedbacks f
               WHERE f.production_order_id = p.id) AS produced_qty
       FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       JOIN production_orders p ON p.order_id = o.id
       JOIN departments d ON d.id = p.department_id
       LEFT JOIN qc_records q ON q.production_order_id = p.id
       WHERE o.status = 'PENDING_QC' AND q.id IS NULL
         AND o.cancelled_at IS NULL AND o.deleted_at IS NULL
       ORDER BY o.due_date, o.created_at`
    );
    return ok(reply, request, {
      tasks: rows.map((row) => ({
        productionOrderId: row.production_order_id,
        orderId: row.order_id,
        orderNo: row.order_no,
        productName: row.product_name,
        spec: row.spec,
        taskQuantity: row.task_quantity,
        producedQty: row.produced_qty,
        processName: row.process_name,
        departmentName: row.department_name,
        dueDate: row.due_date
      }))
    });
  });

  app.get('/tablet/qc/history', qcRole, async (request, reply) => {
    const rows = db.all<{
      id: string;
      order_id: string;
      order_no: string;
      product_name: string;
      spec: string;
      inspected_qty: number;
      qualified_qty: number;
      unqualified_qty: number;
      decision: string | null;
      inspector_name: string;
      decided_by_name: string | null;
      created_at: string;
      decided_at: string | null;
    }>(
      `SELECT q.id, o.id AS order_id, o.order_no, oi.product_name, oi.spec,
              q.inspected_qty, q.qualified_qty, q.unqualified_qty, q.decision,
              i.display_name AS inspector_name, d.display_name AS decided_by_name,
              q.created_at, q.decided_at
       FROM qc_records q
       JOIN production_orders p ON p.id = q.production_order_id
       JOIN orders o ON o.id = p.order_id
       JOIN order_items oi ON oi.id = p.order_item_id
       JOIN users i ON i.id = q.inspector_id
       LEFT JOIN users d ON d.id = q.decided_by
       WHERE o.cancelled_at IS NULL AND o.deleted_at IS NULL
       ORDER BY q.created_at DESC, q.id DESC LIMIT 100`
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        orderId: row.order_id,
        orderNo: row.order_no,
        productName: row.product_name,
        spec: row.spec,
        inspectedQty: row.inspected_qty,
        qualifiedQty: row.qualified_qty,
        unqualifiedQty: row.unqualified_qty,
        decision: row.decision,
        inspectorName: row.inspector_name,
        decidedByName: row.decided_by_name,
        createdAt: row.created_at,
        decidedAt: row.decided_at
      }))
    });
  });

  app.post('/production-orders/:id/qc-records', qcRole, async (request, reply) => {
    const { id: taskId } = validate(idParam, request.params);
    const key = requireIdempotencyKey(request);
    const input = validate(qcRecordSchema, request.body);
    const actor = request.auth!.user;
    if (input.inspectedQuantity !== input.qualifiedQuantity + input.unqualifiedQuantity) {
      throw errors.validation('合格量与不合格量之和必须等于检验量', [
        { path: 'qualifiedQuantity', message: '数量不守恒' }
      ]);
    }

    const result = runIdempotent(
      db,
      { actorId: actor.id, operation: 'qc.record', key, payload: { taskId, ...input } },
      () => {
        const task = db.get<{
          id: string;
          order_id: string;
          quantity: number;
          produced_qty: number;
          order_status: string;
          cancelled_at: string | null;
          deleted_at: string | null;
        }>(
          `SELECT p.id, p.order_id, p.quantity, o.status AS order_status,
                  o.cancelled_at, o.deleted_at,
                  (SELECT COALESCE(SUM(f.quantity), 0) FROM production_feedbacks f
                   WHERE f.production_order_id = p.id) AS produced_qty
           FROM production_orders p JOIN orders o ON o.id = p.order_id WHERE p.id = ?`,
          taskId
        );
        if (!task) throw errors.notFound('生产任务不存在');
        if (task.cancelled_at || task.deleted_at) {
          throw errors.invalidState('订单已撤销或已删除，不能继续录入质检');
        }
        if (task.order_status !== 'PENDING_QC') throw errors.invalidState('订单不在待质检状态');
        const existing = db.get<{ id: string }>('SELECT id FROM qc_records WHERE production_order_id = ?', taskId);
        if (existing) throw errors.conflict('该生产任务已录入质检结果');
        if (input.inspectedQuantity > task.produced_qty) {
          throw errors.quantity('检验量不能超过已完成生产量', {
            produced: task.produced_qty,
            inspected: input.inspectedQuantity
          });
        }
        if (input.inspectedQuantity !== task.produced_qty) {
          throw errors.validation('最低实现为一次全检，检验量必须等于已完成生产量', [
            { path: 'inspectedQuantity', message: `应为 ${task.produced_qty}` }
          ]);
        }
        const qcId = newId();
        const now = nowIso();
        const thresholdExceeded =
          input.unqualifiedQuantity > 0 && input.unqualifiedQuantity / input.inspectedQuantity > QUALITY_THRESHOLD;
        db.run(
          `INSERT INTO qc_records(id, production_order_id, inspected_qty, qualified_qty, unqualified_qty,
                                  inspector_id, decision, decided_by, decided_at, created_at,
                                  mixed_disposition, threshold_exceeded)
           VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, 0, ?)`,
          qcId,
          taskId,
          input.inspectedQuantity,
          input.qualifiedQuantity,
          input.unqualifiedQuantity,
          actor.id,
          now,
          thresholdExceeded ? 1 : 0
        );
        addTimeline(db, {
          orderId: task.order_id,
          eventType: 'QC_RECORDED',
          actor,
          resourceType: 'QC_RECORD',
          resourceId: qcId,
          quantity: input.inspectedQuantity,
          payload: {
            inspected: input.inspectedQuantity,
            qualified: input.qualifiedQuantity,
            unqualified: input.unqualifiedQuantity,
            thresholdExceeded
          }
        });
        notifyAdmins(db, {
          eventType: 'QC_RECORDED',
          title:
            input.unqualifiedQuantity > 0
              ? thresholdExceeded
                ? `不合格率超过 20%：${input.unqualifiedQuantity}/${input.inspectedQuantity} 件，请立即处置`
                : `品控上报不合格 ${input.unqualifiedQuantity} 件，待处置`
              : '品控已录入质检结果',
          body:
            input.unqualifiedQuantity > 0
              ? `生产任务 ${taskId.slice(0, 8)}：检验 ${input.inspectedQuantity}，合格 ${input.qualifiedQuantity}，不合格 ${input.unqualifiedQuantity}。请选择返工或报废，不能直接放行。`
              : `生产任务 ${taskId.slice(0, 8)}：检验 ${input.inspectedQuantity}，合格 ${input.qualifiedQuantity}，等待管理员放行。`,
          resourceType: 'ORDER',
          resourceId: task.order_id,
          dedupeKey: `qc-recorded:${qcId}`
        });
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: 'QC_RECORD',
          resourceType: 'QC_RECORD',
          resourceId: qcId,
          result: 'SUCCESS',
          after: {
            inspected: input.inspectedQuantity,
            qualified: input.qualifiedQuantity,
            unqualified: input.unqualifiedQuantity,
            thresholdExceeded
          }
        });
        return {
          data: {
            id: qcId,
            inspectedQty: input.inspectedQuantity,
            qualifiedQty: input.qualifiedQuantity,
            decision: null,
            thresholdExceeded,
            status: 'AWAITING_DECISION'
          },
          status: 201,
          businessId: qcId
        };
      }
    );
    reply.header('Idempotent-Replayed', String(result.replayed));
    return ok(reply, request, result.data, result.replayed ? 200 : result.status);
  });

  // F（R12）十分钟安全撤销：仅允许撤销最近一条尚未处置的质检记录。
  app.post('/qc-records/:id/void', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const actor = request.auth!.user;
    const record = db.get<{
      id: string;
      production_order_id: string;
      inspected_qty: number;
      qualified_qty: number;
      unqualified_qty: number;
      decision: string | null;
      mixed_disposition: number;
      created_at: string;
      inspector_id: string;
    }>(
      `SELECT id, production_order_id, inspected_qty, qualified_qty, unqualified_qty,
              decision, mixed_disposition, created_at, inspector_id
       FROM qc_records WHERE id = ?`,
      id
    );
    if (!record) throw errors.notFound('质检记录不存在');
    const task = db.get<{ order_id: string }>('SELECT order_id FROM production_orders WHERE id = ?', record.production_order_id);
    if (!task) throw errors.notFound('生产任务不存在');
    const order = getOrderOrThrow(db, task.order_id);
    assertOrderActive(order);
    if (record.decision !== null || record.mixed_disposition === 1) {
      throw errors.invalidState('质检记录已处置，不能撤销；请按更正流程处理');
    }
    const ageMs = Date.now() - Date.parse(record.created_at);
    if (Number.isNaN(ageMs) || ageMs > 10 * 60_000) {
      throw errors.invalidState('质检记录超过 10 分钟，不能安全撤销', { createdAt: record.created_at });
    }
    const latest = db.get<{ id: string }>(
      `SELECT q.id FROM qc_records q JOIN production_orders p ON p.id = q.production_order_id
       WHERE p.order_id = ? ORDER BY q.created_at DESC, q.id DESC LIMIT 1`,
      task.order_id
    );
    if (latest?.id !== record.id) {
      throw errors.invalidState('只能撤销最近一条质检记录，请先撤销后提交的记录');
    }
    db.tx(() => {
      db.run('DELETE FROM qc_records WHERE id = ?', id);
      addTimeline(db, {
        orderId: task.order_id,
        eventType: 'QC_RECORD_VOIDED',
        actor,
        resourceType: 'QC_RECORD',
        resourceId: id,
        quantity: record.inspected_qty,
        payload: { taskId: record.production_order_id, qualified: record.qualified_qty, unqualified: record.unqualified_qty }
      });
      writeAudit(db, {
        requestId: request.id,
        actor,
        action: 'QC_RECORD_VOID',
        resourceType: 'QC_RECORD',
        resourceId: id,
        result: 'SUCCESS',
        before: {
          taskId: record.production_order_id,
          inspected: record.inspected_qty,
          qualified: record.qualified_qty,
          unqualified: record.unqualified_qty,
          inspectorId: record.inspector_id,
          createdAt: record.created_at
        }
      });
    });
    return ok(reply, request, { id, voided: true });
  });

  app.post('/qc-records/:id/decision', qcDecision, async (request, reply) => {
    const { id: qcId } = validate(idParam, request.params);
    const key = requireIdempotencyKey(request);
    const input = validate(decisionSchema, request.body);
    const actor = request.auth!.user;
    if (input.decision === 'PASS' && actor.role !== 'ADMIN') {
      throw errors.forbidden('PASS 放行必须由管理员确认，品控只能记录检验结果或判定返工/报废');
    }
    const qc = db.get<{
      id: string;
      production_order_id: string;
      order_id: string;
      decision: string | null;
      qualified_qty: number;
      unqualified_qty: number;
      order_status: string;
      cancelled_at: string | null;
      deleted_at: string | null;
    }>(
      `SELECT q.id, q.production_order_id, p.order_id, q.decision, q.qualified_qty, q.unqualified_qty,
              o.status AS order_status, o.cancelled_at, o.deleted_at
       FROM qc_records q
       JOIN production_orders p ON p.id = q.production_order_id
       JOIN orders o ON o.id = p.order_id
       WHERE q.id = ?`,
      qcId
    );
    if (!qc) throw errors.notFound('质检记录不存在');
    if (qc.cancelled_at || qc.deleted_at) {
      throw errors.invalidState('订单已撤销或已删除，不能继续处置质检');
    }
    if (qc.decision !== null) {
      const replayReleased = db.get<{ qty: number | null }>(
        `SELECT COALESCE(SUM(q.qualified_qty), 0) AS qty
         FROM qc_records q
         JOIN production_orders p ON p.id = q.production_order_id
         WHERE p.order_id = ? AND (q.decision IS NOT NULL OR q.mixed_disposition = 1)`,
        qc.order_id
      );
      return ok(reply, request, {
        id: qcId,
        decision: qc.decision,
        orderStatus: qc.order_status,
        releasedQty: replayReleased?.qty ?? qc.qualified_qty,
        replayed: true
      });
    }
    if (qc.order_status !== 'PENDING_QC') throw errors.invalidState('订单不在待质检状态');
    if (input.decision === 'PASS' && qc.unqualified_qty > 0) {
      throw errors.invalidState('本次检验存在不合格品，不能直接放行；请选择返工或报废', {
        unqualified: qc.unqualified_qty
      });
    }
    if (input.decision !== 'PASS' && qc.unqualified_qty === 0) {
      throw errors.invalidState('本次检验没有不合格品，无需返工或报废', { unqualified: 0 });
    }

    const result = runIdempotent(
      db,
      { actorId: actor.id, operation: 'qc.decision', key, payload: { qcId, ...input } },
      () => {
        const now = nowIso();
        const updated = db.run(
          `UPDATE qc_records SET decision = ?, decided_by = ?, decided_at = ?
           WHERE id = ? AND decision IS NULL`,
          input.decision,
          actor.id,
          now,
          qcId
        );
        if (Number(updated.changes) !== 1) throw errors.conflict('质检记录已被其他请求处置');

        const allRecords = getQcRecords(db, qc.order_id);
        const itemQty = getSingleItemOrThrow(db, qc.order_id).quantity;
        const releasedQty = allRecords
          .filter((record) => record.decision !== null || record.mixed_disposition === 1)
          .reduce((sum, record) => sum + record.qualified_qty, 0);
        const noPendingDecision = allRecords.every(
          (record) => record.decision !== null || record.mixed_disposition === 1
        );

        let nextStatus: 'QC_DONE' | 'PENDING_QC' | 'IN_PRODUCTION';
        if (!noPendingDecision) {
          // 还有其他质检记录未处置：保持待质检，允许继续处置，避免把未决策记录锁死。
          nextStatus = 'PENDING_QC';
        } else if (releasedQty >= itemQty) {
          // 所有记录已处置且合格放行量覆盖应交量，质检完成。
          nextStatus = 'QC_DONE';
        } else {
          // 放行量不足（返工/报废或部分合格）：退回生产，由管理员补产后再复检。
          nextStatus = 'IN_PRODUCTION';
        }
        db.run('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', nextStatus, now, qc.order_id);
        addTimeline(db, {
          orderId: qc.order_id,
          eventType:
            input.decision === 'PASS'
              ? 'QC_PASSED'
              : input.decision === 'REWORK'
                ? 'QC_REWORKED'
                : 'QC_SCRAPPED',
          actor,
          resourceType: 'QC_RECORD',
          resourceId: qcId,
          quantity: input.decision === 'PASS' ? qc.qualified_qty : qc.unqualified_qty,
          payload: {
            decision: input.decision,
            qualified: qc.qualified_qty,
            unqualified: qc.unqualified_qty,
            released: releasedQty,
            note: input.note
          }
        });
        if (input.decision !== 'PASS') {
          notifyAdmins(db, {
            eventType: 'QC_DISPOSED',
            title: input.decision === 'REWORK' ? '质检不合格已退回返工' : '质检不合格已登记报废',
            body: `订单 ${qc.order_id.slice(0, 8)}：不合格 ${qc.unqualified_qty} 件，订单退回生产，需补产后再送检。`,
            resourceType: 'ORDER',
            resourceId: qc.order_id,
            dedupeKey: `qc-disposed:${qcId}`
          });
        }
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: 'QC_DECISION',
          resourceType: 'QC_RECORD',
          resourceId: qcId,
          result: 'SUCCESS',
          before: { decision: null },
          after: {
            decision: input.decision,
            qualified: qc.qualified_qty,
            unqualified: qc.unqualified_qty,
            released: releasedQty,
            orderStatus: nextStatus
          }
        });
        return {
          data: {
            id: qcId,
            decision: input.decision,
            orderStatus: nextStatus,
            releasedQty,
            unqualifiedQty: qc.unqualified_qty
          },
          businessId: qcId
        };
      }
    );
    reply.header('Idempotent-Replayed', String(result.replayed));
    return ok(reply, request, result.data, result.replayed ? 200 : result.status);
  });

  app.post('/qc-records/:id/mixed-disposition', qcDecision, async (request, reply) => {
    const { id: qcId } = validate(idParam, request.params);
    const key = requireIdempotencyKey(request);
    const input = validate(mixedDispositionSchema, request.body);
    const actor = request.auth!.user;

    const result = runIdempotent(
      db,
      { actorId: actor.id, operation: 'qc.mixed-disposition', key, payload: { qcId, ...input } },
      () => {
        const qc = db.get<{
          id: string;
          production_order_id: string;
          order_id: string;
          order_status: string;
          qualified_qty: number;
          unqualified_qty: number;
          decision: string | null;
          mixed_disposition: number;
          cancelled_at: string | null;
          deleted_at: string | null;
        }>(
          `SELECT q.id, q.production_order_id, p.order_id, q.qualified_qty, q.unqualified_qty,
                  q.decision, q.mixed_disposition, o.status AS order_status, o.cancelled_at, o.deleted_at
           FROM qc_records q
           JOIN production_orders p ON p.id = q.production_order_id
           JOIN orders o ON o.id = p.order_id
           WHERE q.id = ?`,
          qcId
        );
        if (!qc) throw errors.notFound('质检记录不存在');
        if (qc.cancelled_at || qc.deleted_at) throw errors.invalidState('订单已撤销或已删除，不能继续处置质检');
        if (qc.decision !== null) throw errors.conflict('该记录已按整条模式处置，不能改用混合处置');
        if (qc.mixed_disposition === 1) throw errors.conflict('该记录已按数量混合处置');
        if (qc.unqualified_qty <= 0) throw errors.invalidState('本次检验没有不合格品，无需返工或报废');
        if (qc.order_status !== 'PENDING_QC') throw errors.invalidState('订单不在待质检状态');
        if (input.reworkQuantity + input.scrapQuantity !== qc.unqualified_qty) {
          throw errors.validation('返工量与报废量之和必须等于不合格数量', [
            { path: 'reworkQuantity', message: `不合格数为 ${qc.unqualified_qty}` }
          ]);
        }

        const now = nowIso();
        const source = db.get<{
          order_item_id: string;
          department_id: string;
          process_name: string;
          unit_price_cents: number;
          due_date: string;
        }>(
          `SELECT p.order_item_id, p.department_id, p.process_name, p.unit_price_cents, o.due_date
           FROM production_orders p JOIN orders o ON o.id = p.order_id WHERE p.id = ?`,
          qc.production_order_id
        );
        if (!source) throw errors.notFound('原生产任务不存在');

        db.tx(() => {
          db.run(
            `UPDATE qc_records
             SET mixed_disposition = 1, rework_qty = ?, scrap_qty = ?, decided_by = ?, decided_at = ?
             WHERE id = ? AND decision IS NULL AND mixed_disposition = 0`,
            input.reworkQuantity,
            input.scrapQuantity,
            actor.id,
            now,
            qcId
          );

          let reworkTaskId: string | null = null;
          if (input.reworkQuantity > 0) {
            reworkTaskId = newId();
            db.run(
              `INSERT INTO production_orders(id, order_id, order_item_id, department_id, assignee_id,
                                             process_name, quantity, unit_price_cents, price_visible,
                                             due_date, created_by, created_at,
                                             source_qc_id, source_production_order_id)
               VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
              reworkTaskId,
              qc.order_id,
              source.order_item_id,
              source.department_id,
              `返工·${source.process_name}`,
              input.reworkQuantity,
              source.unit_price_cents,
              source.due_date,
              actor.id,
              now,
              qcId,
              qc.production_order_id
            );
          }

          const releasedRow = db.get<{ qty: number | null }>(
            `SELECT COALESCE(SUM(q.qualified_qty), 0) AS qty
             FROM qc_records q
             JOIN production_orders p ON p.id = q.production_order_id
             WHERE p.order_id = ? AND (q.decision IS NOT NULL OR q.mixed_disposition = 1)`,
            qc.order_id
          );
          const releasedQty = releasedRow?.qty ?? 0;
          const itemQty = getSingleItemOrThrow(db, qc.order_id).quantity;
          const nextStatus = releasedQty >= itemQty ? 'QC_DONE' : 'IN_PRODUCTION';
          db.run('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', nextStatus, now, qc.order_id);

          addTimeline(db, {
            orderId: qc.order_id,
            eventType: 'QC_MIXED_DISPOSITION',
            actor,
            resourceType: 'QC_RECORD',
            resourceId: qcId,
            quantity: qc.unqualified_qty,
            payload: {
              qualified: qc.qualified_qty,
              rework: input.reworkQuantity,
              scrap: input.scrapQuantity,
              reworkTaskId,
              released: releasedQty
            }
          });
          notifyAdmins(db, {
            eventType: 'QC_MIXED_DISPOSITION',
            title: '质检已按数量混合处置',
            body: `合格 ${qc.qualified_qty} 件放行，返工 ${input.reworkQuantity} 件，报废 ${input.scrapQuantity} 件；${
              nextStatus === 'QC_DONE' ? '放行量已覆盖应交量' : '已退回生产等待补产'
            }。${input.note ? '说明：' + input.note : ''}`,
            resourceType: 'ORDER',
            resourceId: qc.order_id,
            dedupeKey: `qc-mixed:${qcId}`
          });
          writeAudit(db, {
            requestId: request.id,
            actor,
            action: 'QC_MIXED_DISPOSITION',
            resourceType: 'QC_RECORD',
            resourceId: qcId,
            result: 'SUCCESS',
            before: { decision: null },
            after: {
              qualified: qc.qualified_qty,
              rework: input.reworkQuantity,
              scrap: input.scrapQuantity,
              reworkTaskId,
              released: releasedQty,
              orderStatus: nextStatus,
              note: input.note
            }
          });
        });

        return {
          data: {
            id: qcId,
            mode: 'MIXED',
            qualifiedQty: qc.qualified_qty,
            reworkQty: input.reworkQuantity,
            scrapQty: input.scrapQuantity
          },
          businessId: qcId
        };
      }
    );
    reply.header('Idempotent-Replayed', String(result.replayed));
    return ok(reply, request, result.data, result.replayed ? 200 : result.status);
  });

  app.get('/orders/:id/qc', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    getOrderOrThrow(db, id);
    return ok(reply, request, {
      qc: getQcRecords(db, id).map((record) => ({
        id: record.id,
        inspectedQty: record.inspected_qty,
        qualifiedQty: record.qualified_qty,
        unqualifiedQty: record.unqualified_qty,
        reworkQty: record.rework_qty ?? null,
        scrapQty: record.scrap_qty ?? null,
        mixedDisposition: record.mixed_disposition === 1,
        thresholdExceeded: record.threshold_exceeded === 1,
        inspectorName: record.inspector_name,
        decision: record.decision,
        decidedByName: record.decided_by_name,
        decidedAt: record.decided_at,
        createdAt: record.created_at
      }))
    });
  });
}
