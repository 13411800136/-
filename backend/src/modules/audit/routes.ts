import type { FastifyInstance } from 'fastify';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { createAuthenticate, requireAdmin } from '../../common/auth.js';
import { writeAudit } from '../../common/audit.js';
import { errors } from '../../common/errors.js';
import { ok, pageMeta } from '../../common/http.js';
import { businessDate, nowIso } from '../../common/time.js';
import { validate } from '../../common/validation.js';
import { auditArchiveHandler } from './archive.js';
import type { AppContext } from '../../common/types.js';

const auditQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
  resourceType: z.string().trim().max(50).optional(),
  resourceId: z.string().trim().max(100).optional(),
  result: z.enum(['SUCCESS', 'FAILURE']).optional(),
  keyword: z.string().trim().max(80).optional(),
  actor: z.string().trim().max(60).optional(),
  action: z.string().trim().max(60).optional(),
  from: z.string().trim().max(30).optional(),
  to: z.string().trim().max(30).optional()
});

type AuditQuery = z.infer<typeof auditQuery>;

/** 把查询条件翻译为 SQL，列表、导出、统计共用，保证口径一致。 */
function buildWhere(query: Partial<AuditQuery>): { sql: string; params: Array<string | number> } {
  const where: string[] = [];
  const params: Array<string | number> = [];
  if (query.resourceType) {
    where.push('resource_type = ?');
    params.push(query.resourceType);
  }
  if (query.resourceId) {
    where.push('resource_id = ?');
    params.push(query.resourceId);
  }
  if (query.result) {
    where.push('result = ?');
    params.push(query.result);
  }
  if (query.keyword) {
    where.push('(action LIKE ? OR actor_name LIKE ? OR resource_id LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  if (query.actor) {
    where.push('actor_name LIKE ?');
    params.push(`%${query.actor}%`);
  }
  if (query.action) {
    where.push('action LIKE ?');
    params.push(`${query.action}%`);
  }
  if (query.from) {
    where.push('created_at >= ?');
    params.push(query.from);
  }
  if (query.to) {
    where.push('created_at <= ?');
    params.push(query.to);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function registerAuditRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const admin = { preHandler: [authenticate, requireAdmin] };

  app.get('/audit-logs', admin, async (request, reply) => {
    const query = validate(auditQuery, request.query);
    const { sql: whereSql, params } = buildWhere(query);
    const total = db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM audit_logs ${whereSql}`,
      ...params
    );
    const rows = db.all<{
      id: string;
      request_id: string;
      actor_name: string;
      action: string;
      resource_type: string;
      resource_id: string | null;
      result: string;
      error_code: string | null;
      before_json: string | null;
      after_json: string | null;
      detail: string | null;
      created_at: string;
    }>(
      `SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      ...params,
      query.pageSize,
      (query.page - 1) * query.pageSize
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        requestId: row.request_id,
        actorName: row.actor_name,
        action: row.action,
        resourceType: row.resource_type,
        resourceId: row.resource_id,
        result: row.result,
        errorCode: row.error_code,
        before: row.before_json ? (JSON.parse(row.before_json) as unknown) : null,
        after: row.after_json ? (JSON.parse(row.after_json) as unknown) : null,
        detail: row.detail,
        createdAt: row.created_at
      })),
      pagination: pageMeta(total?.count ?? 0, query.page, query.pageSize)
    });
  });

  app.post('/audit-logs/archive', admin, auditArchiveHandler(ctx));

  // F（R23）批量导出：与列表同口径，CSV 供对账，XLSX 供归档。
  app.get('/audit-logs/export', admin, async (request, reply) => {
    const query = validate(auditQuery.partial(), request.query);
    const format = (request.query as { format?: string }).format === 'xlsx' ? 'xlsx' : 'csv';
    const { sql: whereSql, params } = buildWhere(query);
    const rows = db.all<{
      created_at: string;
      actor_name: string;
      action: string;
      resource_type: string;
      resource_id: string | null;
      result: string;
      error_code: string | null;
      request_id: string;
      before_json: string | null;
      after_json: string | null;
    }>(
      `SELECT created_at, actor_name, action, resource_type, resource_id, result, error_code, request_id,
              before_json, after_json
       FROM audit_logs ${whereSql}
       ORDER BY created_at DESC, id DESC LIMIT 10000`,
      ...params
    );
    const header = ['时间', '操作者', '动作', '资源类型', '资源ID', '结果', '错误码', '请求ID', '变更前', '变更后'];
    const body = rows.map((row) => [
      row.created_at,
      row.actor_name,
      row.action,
      row.resource_type,
      row.resource_id ?? '',
      row.result,
      row.error_code ?? '',
      row.request_id,
      row.before_json ?? '',
      row.after_json ?? ''
    ]);
    const filename = `audit-${businessDate()}`;
    if (format === 'csv') {
      const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
      const csv = [header, ...body].map((line) => line.map((cell) => escape(String(cell))).join(',')).join('\r\n');
      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="${filename}.csv"`);
      return reply.send(`\uFEFF${csv}`);
    }
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('审计日志');
    sheet.addRow(header);
    body.forEach((line) => sheet.addRow(line));
    sheet.getRow(1).font = { bold: true };
    sheet.columns.forEach((column) => {
      column.width = 20;
    });
    const buffer = await workbook.xlsx.writeBuffer();
    reply.header(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    reply.header('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
    return reply.send(Buffer.from(buffer));
  });

  // F（R23）保留策略：默认保留 180 天，只允许清理早于 30 天的记录；清理本身写一条审计。
  app.get('/audit-logs/retention', admin, async (request, reply) => {
    const retentionDays = Math.max(30, Number(process.env.AUDIT_RETENTION_DAYS ?? 180) || 180);
    const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
    const stats = db.get<{ total: number; expired: number; oldest: string | null }>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN created_at < ? THEN 1 ELSE 0 END), 0) AS expired,
              MIN(created_at) AS oldest
       FROM audit_logs`,
      cutoff
    );
    return ok(reply, request, {
      retentionDays,
      minRetentionDays: 30,
      cutoff,
      total: stats?.total ?? 0,
      expired: stats?.expired ?? 0,
      oldest: stats?.oldest ?? null
    });
  });

  app.post('/audit-logs/cleanup', admin, async (request, reply) => {
    const input = validate(
      z.object({ olderThanDays: z.coerce.number().int().min(30).max(3650).default(180) }),
      request.body ?? {}
    );
    const actor = request.auth!.user;
    const cutoff = new Date(Date.now() - input.olderThanDays * 86_400_000).toISOString();
    const deleted = db.run('DELETE FROM audit_logs WHERE created_at < ?', cutoff);
    const removed = Number(deleted.changes ?? 0);
    writeAudit(db, {
      requestId: request.id,
      actor,
      action: 'AUDIT_CLEANUP',
      resourceType: 'AUDIT_LOG',
      resourceId: 'batch',
      result: 'SUCCESS',
      after: { olderThanDays: input.olderThanDays, cutoff, deleted: removed, at: nowIso() }
    });
    return ok(reply, request, { olderThanDays: input.olderThanDays, cutoff, deleted: removed });
  });

  app.delete('/audit-logs/:id', admin, async () => {
    throw errors.feature('审计日志为受保护记录，任何角色都不能删除或修改');
  });

  app.patch('/audit-logs/:id', admin, async () => {
    throw errors.feature('审计日志为受保护记录，任何角色都不能删除或修改');
  });
}
