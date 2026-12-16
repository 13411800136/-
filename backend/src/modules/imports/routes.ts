import type { FastifyInstance } from 'fastify';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { newId } from '../../common/crypto.js';
import { writeAudit } from '../../common/audit.js';
import { createAuthenticate, requireAdmin } from '../../common/auth.js';
import { errors } from '../../common/errors.js';
import { ok } from '../../common/http.js';
import { requireIdempotencyKey, runIdempotent } from '../../common/idempotency.js';
import { nowIso } from '../../common/time.js';
import { validate } from '../../common/validation.js';
import type { AppContext } from '../../common/types.js';

/**
 * F（R18）Excel 导入：客户 / 供应商 / 配件。
 * 流程固定为“下载模板 → 上传预览（逐行校验）→ 确认导入（事务、全有或全无）”，
 * 不做“部分成功”，避免导入一半后难以对账。
 */

type EntityKey = 'customers' | 'suppliers' | 'parts';

interface EntityConfig {
  table: string;
  label: string;
  headers: string[];
  fields: Array<{ key: string; header: string; required?: boolean; max: number; fallback?: string }>;
  insertSql: string;
}

const MAX_ROWS = 1000;
const CODE_RE = /^[A-Za-z0-9_-]{2,32}$/;

const ENTITIES: Record<EntityKey, EntityConfig> = {
  customers: {
    table: 'customers',
    label: '客户',
    headers: ['编码', '名称', '联系人', '税号', '地址'],
    fields: [
      { key: 'code', header: '编码', required: true, max: 32 },
      { key: 'name', header: '名称', required: true, max: 80 },
      { key: 'contact', header: '联系人', max: 80 },
      { key: 'taxNo', header: '税号', max: 50 },
      { key: 'address', header: '地址', max: 200 }
    ],
    insertSql: `INSERT INTO customers(id, code, name, contact, tax_no, address, active, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  },
  suppliers: {
    table: 'suppliers',
    label: '供应商',
    headers: ['编码', '名称', '联系人'],
    fields: [
      { key: 'code', header: '编码', required: true, max: 32 },
      { key: 'name', header: '名称', required: true, max: 80 },
      { key: 'contact', header: '联系人', max: 80 }
    ],
    insertSql: `INSERT INTO suppliers(id, code, name, contact, active, created_at, updated_at)
                VALUES (?, ?, ?, ?, 1, ?, ?)`
  },
  parts: {
    table: 'parts',
    label: '配件',
    headers: ['编码', '名称', '规格', '单位'],
    fields: [
      { key: 'code', header: '编码', required: true, max: 32 },
      { key: 'name', header: '名称', required: true, max: 80 },
      { key: 'spec', header: '规格', max: 120 },
      { key: 'unit', header: '单位', max: 20, fallback: '件' }
    ],
    insertSql: `INSERT INTO parts(id, code, name, spec, unit, active, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
  }
};

const ENTITY_KEYS = Object.keys(ENTITIES) as EntityKey[];

function assertEntity(value: string): EntityKey {
  const entity = ENTITY_KEYS.find((key) => key === value);
  if (!entity) throw errors.notFound('不支持的导入对象');
  return entity;
}

type RowValue = Record<string, string>;

interface ParsedRow {
  rowNumber: number;
  values: RowValue;
  errors: string[];
}

function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object' && 'text' in value) return String((value as { text: unknown }).text).trim();
  if (typeof value === 'object' && 'result' in value) return String((value as { result: unknown }).result).trim();
  return '';
}

async function parseWorkbook(buffer: Buffer, entity: EntityKey): Promise<ParsedRow[]> {
  const config = ENTITIES[entity];
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw errors.validation('文件不是有效的 xlsx，请使用下载的模板');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw errors.validation('工作簿中没有工作表');
  const headerRow = sheet.getRow(1);
  const headerIndex = new Map<string, number>();
  headerRow.eachCell((cell, colNumber) => {
    const text = cellText(cell);
    if (text) headerIndex.set(text, colNumber);
  });
  // 只有必填列必须在表头中出现；可选列缺失时按空值处理，便于用户精简模板
  const missing = config.fields
    .filter((field) => field.required && !headerIndex.has(field.header))
    .map((field) => field.header);
  if (missing.length > 0) {
    throw errors.validation(`表头缺少：${missing.join('、')}`, [
      { path: 'header', message: `期望表头：${config.headers.join('、')}` }
    ]);
  }
  const rows: ParsedRow[] = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const values: RowValue = {};
    for (const field of config.fields) {
      const column = headerIndex.get(field.header);
      values[field.key] = column ? cellText(row.getCell(column)) : '';
    }
    if (Object.values(values).every((value) => value === '')) continue;
    rows.push({ rowNumber, values, errors: [] });
    if (rows.length > MAX_ROWS) {
      throw errors.validation(`单次最多导入 ${MAX_ROWS} 行，请拆分文件`);
    }
  }
  if (rows.length === 0) throw errors.validation('没有读到数据行，请从第 2 行开始填写');
  return rows;
}

function validateRows(db: AppContext['db'], entity: EntityKey, rows: Array<{ rowNumber: number; values: RowValue }>): ParsedRow[] {
  const config = ENTITIES[entity];
  const seen = new Set<string>();
  const existing = new Set(
    db.all<{ code: string }>(`SELECT code FROM ${config.table}`).map((row) => row.code.toUpperCase())
  );
  return rows.map((row) => {
    const errors: string[] = [];
    const values: RowValue = {};
    for (const field of config.fields) {
      const raw = (row.values[field.key] ?? '').trim();
      if (field.required && !raw) errors.push(`${field.header}不能为空`);
      if (raw.length > field.max) errors.push(`${field.header}不能超过 ${field.max} 个字符`);
      values[field.key] = raw || field.fallback || '';
    }
    const code = values.code ?? '';
    if (code && !CODE_RE.test(code)) {
      errors.push('编码需 2–32 位，仅允许字母、数字、下划线和短横线');
    }
    if (code) {
      const upper = code.toUpperCase();
      if (seen.has(upper)) errors.push('编码在文件内重复');
      seen.add(upper);
      if (existing.has(upper)) errors.push('编码已存在，不能重复导入');
    }
    return { rowNumber: row.rowNumber, values, errors };
  });
}

export async function registerImportRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config: appConfig } = ctx;
  const authenticate = createAuthenticate(db, appConfig);
  const admin = { preHandler: [authenticate, requireAdmin] };

  // 模板：表头 + 两行示例，示例行用明显占位，避免被当成真实数据
  app.get('/imports/template/:entity', admin, async (request, reply) => {
    const { entity: rawEntity } = validate(z.object({ entity: z.string() }), request.params);
    const entity = assertEntity(rawEntity);
    const spec = ENTITIES[entity];
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(spec.label);
    sheet.columns = spec.fields.map((field) => ({
      header: field.header,
      key: field.key,
      width: Math.max(12, field.max > 40 ? 30 : 16)
    }));
    sheet.getRow(1).font = { bold: true };
    const sample: RowValue =
      entity === 'parts'
        ? { code: 'PART-100', name: '示例配件', spec: '示例规格', unit: '件' }
        : { code: entity === 'customers' ? 'CUS-100' : 'SUP-100', name: '示例名称', contact: '张三' };
    sheet.addRow(sample);
    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `${spec.label}导入模板.xlsx`;
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header(
      'Content-Disposition',
      `attachment; filename="import-${entity}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`
    );
    return reply.send(Buffer.from(buffer));
  });

  // 预览：逐行校验，返回可直接展示的错误；不写库
  app.post('/imports/preview/:entity', admin, async (request, reply) => {
    const { entity: rawEntity } = validate(z.object({ entity: z.string() }), request.params);
    const entity = assertEntity(rawEntity);
    const upload = await request.file();
    if (!upload) throw errors.validation('请选择要导入的 xlsx 文件');
    if (!/\.xlsx$/i.test(upload.filename)) {
      upload.file.resume();
      throw errors.validation('只支持 .xlsx 文件，请使用下载的模板');
    }
    let buffer: Buffer;
    try {
      buffer = await upload.toBuffer();
    } catch (error) {
      if ((error as Error).message.includes('file size')) throw errors.validation('文件过大');
      throw error;
    }
    const parsed = await parseWorkbook(buffer, entity);
    const validated = validateRows(db, entity, parsed);
    const invalid = validated.filter((row) => row.errors.length > 0);
    return ok(reply, request, {
      entity,
      label: ENTITIES[entity].label,
      headers: ENTITIES[entity].headers,
      total: validated.length,
      validCount: validated.length - invalid.length,
      invalidCount: invalid.length,
      rows: validated
    });
  });

  const confirmSchema = z.object({
    rows: z
      .array(
        z.object({
          values: z.record(z.string(), z.string())
        })
      )
      .min(1, '没有可导入的行')
      .max(MAX_ROWS)
  });

  // 确认导入：重新校验（防止预览与提交之间数据变化），事务内全量写入
  app.post('/imports/:entity/confirm', admin, async (request, reply) => {
    const { entity: rawEntity } = validate(z.object({ entity: z.string() }), request.params);
    const entity = assertEntity(rawEntity);
    const key = requireIdempotencyKey(request);
    const input = validate(confirmSchema, request.body);
    const actor = request.auth!.user;
    const spec = ENTITIES[entity];

    const result = runIdempotent(
      db,
      { actorId: actor.id, operation: `import.${entity}`, key, payload: input },
      () => {
        const rows = input.rows.map((row, index) => ({ rowNumber: index + 2, values: row.values }));
        const validated = validateRows(db, entity, rows);
        const invalid = validated.filter((row) => row.errors.length > 0);
        if (invalid.length > 0) {
          throw errors.validation('存在不合法的行，已取消整批导入', {
            rows: invalid.map((row) => ({ rowNumber: row.rowNumber, errors: row.errors }))
          });
        }
        const now = nowIso();
        db.tx(() => {
          for (const row of validated) {
            const values = spec.fields.map((field) => row.values[field.key] ?? '');
            db.run(spec.insertSql, newId(), ...values, now, now);
          }
          writeAudit(db, {
            requestId: request.id,
            actor,
            action: 'MASTER_IMPORT',
            resourceType: 'MASTER',
            resourceId: entity,
            result: 'SUCCESS',
            after: { entity, rows: validated.length }
          });
        });
        return {
          data: { entity, label: spec.label, created: validated.length },
          status: 201,
          businessId: null
        };
      }
    );
    reply.header('Idempotent-Replayed', String(result.replayed));
    return ok(reply, request, result.data, result.replayed ? 200 : result.status);
  });
}
