import ExcelJS from 'exceljs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { writeAudit } from '../../common/audit.js';
import { ok } from '../../common/http.js';
import { validate } from '../../common/validation.js';
import { getArchiveDir } from '../settings/routes.js';
import type { AppContext } from '../../common/types.js';

const archiveSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, '月份格式应为 YYYY-MM')
    .optional()
});

interface AuditArchiveRow {
  request_id: string;
  actor_name: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  result: string;
  error_code: string | null;
  detail: string | null;
  created_at: string;
}

function previousMonth(): string {
  const now = new Date(Date.now() - 8 * 60 * 60 * 1000);
  const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthRange(month: string): { startIso: string; endIso: string } {
  const [year, monthIndex] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year!, monthIndex! - 1, 1) - 8 * 60 * 60 * 1000);
  const end = new Date(Date.UTC(year!, monthIndex!, 1) - 8 * 60 * 60 * 1000);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

const HEADERS = ['时间', '操作者', '操作', '资源类型', '资源ID', '结果', '错误码', '请求ID', '详情'];

export function auditArchiveHandler(ctx: AppContext) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const actor = request.auth!.user;
    const input = validate(archiveSchema, request.body ?? {}) as { month?: string };
    const month = input.month ?? previousMonth();
    const { startIso, endIso } = monthRange(month);
    const rows = ctx.db.all<AuditArchiveRow>(
      `SELECT request_id, actor_name, action, resource_type, resource_id, result, error_code, detail, created_at
       FROM audit_logs
       WHERE created_at >= ? AND created_at < ?
       ORDER BY created_at ASC, request_id ASC`,
      startIso,
      endIso
    );

    const archiveDir = getArchiveDir(ctx);
    mkdirSync(archiveDir, { recursive: true });
    const baseName = `${month}-审计日志`;

    const csvLines = [HEADERS.join(',')];
    for (const row of rows) {
      csvLines.push(
        [row.created_at, row.actor_name, row.action, row.resource_type, row.resource_id ?? '', row.result, row.error_code ?? '', row.request_id, row.detail ?? '']
          .map((value) => `"${String(value).replace(/"/g, '""')}"`)
          .join(',')
      );
    }
    const csvPath = join(archiveDir, `${baseName}.csv`);
    writeFileSync(csvPath, `\uFEFF${csvLines.join('\r\n')}`, 'utf8');

    const workbook = new ExcelJS.Workbook();
    workbook.creator = '厂序 FactoryFlow';
    const sheet = workbook.addWorksheet('审计日志');
    sheet.addRow(HEADERS);
    sheet.getRow(1).font = { bold: true };
    for (const row of rows) {
      sheet.addRow([
        row.created_at,
        row.actor_name,
        row.action,
        row.resource_type,
        row.resource_id ?? '',
        row.result,
        row.error_code ?? '',
        row.request_id,
        row.detail ?? ''
      ]);
    }
    const widths = [20, 16, 30, 16, 20, 8, 12, 20, 44];
    sheet.columns.forEach((column, index) => {
      column.width = widths[index] ?? 18;
    });
    const xlsxPath = join(archiveDir, `${baseName}.xlsx`);
    await workbook.xlsx.writeFile(xlsxPath);

    writeAudit(ctx.db, {
      requestId: request.id,
      actor: { id: actor.id, displayName: actor.displayName },
      action: 'ARCHIVE_AUDIT_LOGS',
      resourceType: 'AUDIT_LOG',
      resourceId: month,
      result: 'SUCCESS',
      detail: `归档 ${month} 审计日志 ${rows.length} 条`,
      after: { month, count: rows.length, xlsxPath, csvPath }
    });

    return ok(reply, request, { month, count: rows.length, archiveDir, xlsxPath, csvPath });
  };
}