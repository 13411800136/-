import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { hashPassword, newId } from '../../common/crypto.js';
import { errors } from '../../common/errors.js';
import { writeAudit } from '../../common/audit.js';
import { createAuthenticate, requireAdmin } from '../../common/auth.js';
import { ok } from '../../common/http.js';
import { nowIso } from '../../common/time.js';
import { idParam, requiredText, shortText, validate } from '../../common/validation.js';
import { moneyInput } from '../../common/validation.js';
import { formatCents } from '../../common/money.js';
import type { AppContext, AuthUser, Role } from '../../common/types.js';

const codeSchema = z
  .string()
  .trim()
  .min(2, '编码至少 2 位')
  .max(32, '编码最多 32 位')
  .regex(/^[A-Za-z0-9_-]+$/, '编码仅允许字母、数字、下划线和短横线');

const masterCreate = z.object({
  code: codeSchema,
  name: requiredText(80, '名称'),
  contact: shortText(80, '联系方式').default('')
});

const masterPatch = z.object({
  name: requiredText(80, '名称').optional(),
  contact: shortText(80, '联系方式').optional(),
  active: z.boolean().optional()
});

const customerCreate = masterCreate.extend({
  taxNo: shortText(50, '税号').default(''),
  address: shortText(200, '地址').default('')
});

const customerPatch = masterPatch.extend({
  taxNo: shortText(50, '税号').optional(),
  address: shortText(200, '地址').optional()
});

const listQuery = z.object({
  search: z.string().trim().max(80).optional(),
  active: z.enum(['0', '1']).optional()
});

const partCreate = z.object({
  code: codeSchema,
  name: requiredText(80, '名称'),
  spec: shortText(120, '规格').default(''),
  unit: shortText(20, '单位').default('件')
});

const partPatch = z.object({
  name: requiredText(80, '名称').optional(),
  spec: shortText(120, '规格').optional(),
  unit: shortText(20, '单位').optional(),
  active: z.boolean().optional()
});

const departmentCreate = z.object({
  name: requiredText(40, '部门名称'),
  category: z.enum(['PRODUCTION', 'LOGISTICS', 'QC', 'PACKING'])
});

const userCreate = z.object({
  username: z
    .string()
    .trim()
    .min(3, '用户名至少 3 位')
    .max(32, '用户名最多 32 位')
    .regex(/^[A-Za-z0-9_]+$/, '用户名仅允许字母、数字和下划线'),
  displayName: requiredText(40, '姓名'),
  role: z.enum(['ADMIN', 'LOGISTICS', 'PRODUCTION', 'QC', 'PACKING']),
  departmentId: z.string().min(1).nullable().optional(),
  password: z.string().min(8, '密码至少 8 位').max(72, '密码最多 72 位')
});

const userPatch = z.object({
  displayName: requiredText(40, '姓名').optional(),
  departmentId: z.string().min(1).nullable().optional(),
  active: z.boolean().optional(),
  role: z.enum(['ADMIN', 'LOGISTICS', 'PRODUCTION', 'QC', 'PACKING']).optional(),
  password: z.string().min(8, '密码至少 8 位').max(72, '密码最多 72 位').optional(),
  deviceControlEnabled: z.boolean().optional()
});

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

function assertCodeWritable(
  db: AppContext['db'],
  table: 'customers' | 'suppliers' | 'parts',
  id: string,
  actor: AuthUser,
  before: Record<string, unknown>,
  patch: Record<string, unknown>,
  requestId: string,
  columnMap: Record<string, string> = {}
): void {
  const sets: string[] = [];
  const params: Array<string | number> = [];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    sets.push(`${columnMap[key] ?? key} = ?`);
    params.push(typeof value === 'boolean' ? (value ? 1 : 0) : (value as string));
  }
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  params.push(nowIso());
  params.push(id);
  db.run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, ...params);
  const after = db.get<Record<string, unknown>>(`SELECT * FROM ${table} WHERE id = ?`, id);
  writeAudit(db, {
    requestId,
    actor,
    action: `${table.toUpperCase()}_UPDATE`,
    resourceType: table.toUpperCase(),
    resourceId: id,
    result: 'SUCCESS',
    before,
    after
  });
}

function registerMasterResource(
  app: FastifyInstance,
  ctx: AppContext,
  options: {
    table: 'customers' | 'suppliers';
    path: string;
    label: string;
    createSchema: typeof masterCreate;
    patchSchema: typeof masterPatch;
    extraFields?: Array<{ key: string; column: string }>;
  }
): void {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const admin = { preHandler: [authenticate, requireAdmin] };

  app.get(`/${options.path}`, admin, async (request, reply) => {
    const query = validate(listQuery, request.query);
    const where: string[] = [];
    const params: Array<string | number> = [];
    if (query.search) {
      where.push('(name LIKE ? OR code LIKE ? OR contact LIKE ?)');
      const like = `%${query.search}%`;
      params.push(like, like, like);
    }
    if (query.active) {
      where.push('active = ?');
      params.push(Number(query.active));
    }
    const sql = `SELECT * FROM ${options.table} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
                 ORDER BY active DESC, created_at DESC LIMIT 200`;
    const rows = db.all<Record<string, unknown>>(sql, ...params);
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        contact: row.contact,
        ...Object.fromEntries(
          (options.extraFields ?? []).map((field) => [field.key, row[field.column] ?? ''])
        ),
        active: row.active === 1,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      }))
    });
  });

  app.post(`/${options.path}`, admin, async (request, reply) => {
    const input = validate(options.createSchema, request.body);
    const actor = request.auth!.user;
    const id = newId();
    const now = nowIso();
    const extraInput = input as unknown as Record<string, unknown>;
    const extraFields = options.extraFields ?? [];
    const columns = ['id', 'code', 'name', 'contact', ...extraFields.map((field) => field.column), 'active', 'created_at', 'updated_at'];
    const values = [
      id,
      input.code.toUpperCase(),
      input.name,
      input.contact,
      ...extraFields.map((field) => String(extraInput[field.key] ?? '')),
      1,
      now,
      now
    ];
    try {
      db.tx(() => {
        db.run(
          `INSERT INTO ${options.table}(${columns.join(', ')})
           VALUES (${columns.map(() => '?').join(', ')})`,
          ...values
        );
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: `${options.table.toUpperCase()}_CREATE`,
          resourceType: options.table.toUpperCase(),
          resourceId: id,
          result: 'SUCCESS',
          after: { ...input, code: input.code.toUpperCase() }
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw errors.conflict(`${options.label}编码已存在：${input.code.toUpperCase()}`);
      throw error;
    }
    return ok(reply, request, { id, code: input.code.toUpperCase() }, 201);
  });

  app.patch(`/${options.path}/:id`, admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const patch = validate(options.patchSchema, request.body);
    const actor = request.auth!.user;
    const before = db.get<Record<string, unknown>>(`SELECT * FROM ${options.table} WHERE id = ?`, id);
    if (!before) throw errors.notFound(`${options.label}不存在`);
    const columnMap = Object.fromEntries(
      (options.extraFields ?? []).map((field) => [field.key, field.column])
    );
    db.tx(() => assertCodeWritable(db, options.table, id, actor, before, patch, request.id, columnMap));
    return ok(reply, request, { id, updated: true });
  });
}

export async function registerMasterRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const admin = { preHandler: [authenticate, requireAdmin] };

  registerMasterResource(app, ctx, {
    table: 'customers',
    path: 'customers',
    label: '客户',
    createSchema: customerCreate,
    patchSchema: customerPatch,
    extraFields: [
      { key: 'taxNo', column: 'tax_no' },
      { key: 'address', column: 'address' }
    ]
  });
  registerMasterResource(app, ctx, {
    table: 'suppliers',
    path: 'suppliers',
    label: '供应商',
    createSchema: masterCreate,
    patchSchema: masterPatch
  });

  app.get('/parts', admin, async (request, reply) => {
    const query = validate(listQuery, request.query);
    const where: string[] = [];
    const params: Array<string | number> = [];
    if (query.search) {
      where.push('(name LIKE ? OR code LIKE ? OR spec LIKE ?)');
      const like = `%${query.search}%`;
      params.push(like, like, like);
    }
    if (query.active) {
      where.push('active = ?');
      params.push(Number(query.active));
    }
    const rows = db.all<Record<string, unknown>>(
      `SELECT parts.*,
              (SELECT pi.unit_price_cents FROM purchase_items pi
                WHERE pi.part_id = parts.id
                ORDER BY pi.created_at DESC LIMIT 1) AS last_purchase_price_cents,
              (SELECT ps.supplier_id FROM part_suppliers ps
                WHERE ps.part_id = parts.id AND ps.is_default = 1 LIMIT 1) AS default_supplier_id,
              (SELECT s.name FROM part_suppliers ps JOIN suppliers s ON s.id = ps.supplier_id
                WHERE ps.part_id = parts.id AND ps.is_default = 1 LIMIT 1) AS default_supplier_name,
              (SELECT ps.unit_price_cents FROM part_suppliers ps
                WHERE ps.part_id = parts.id AND ps.is_default = 1 LIMIT 1) AS default_supplier_price_cents
       FROM parts ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY active DESC, created_at DESC LIMIT 200`,
      ...params
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        spec: row.spec,
        unit: row.unit,
        active: row.active === 1,
        lastPurchasePriceCents:
          row.last_purchase_price_cents === null || row.last_purchase_price_cents === undefined
            ? null
            : Number(row.last_purchase_price_cents),
        defaultSupplier: row.default_supplier_id
          ? {
              id: String(row.default_supplier_id),
              name: String(row.default_supplier_name ?? ''),
              unitPriceCents: Number(row.default_supplier_price_cents ?? 0)
            }
          : null,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      }))
    });
  });

  app.post('/parts', admin, async (request, reply) => {
    const input = validate(partCreate, request.body);
    const actor = request.auth!.user;
    const id = newId();
    const now = nowIso();
    try {
      db.tx(() => {
        db.run(
          `INSERT INTO parts(id, code, name, spec, unit, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          id,
          input.code.toUpperCase(),
          input.name,
          input.spec,
          input.unit,
          now,
          now
        );
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: 'PARTS_CREATE',
          resourceType: 'PART',
          resourceId: id,
          result: 'SUCCESS',
          after: { ...input, code: input.code.toUpperCase() }
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw errors.conflict(`配件编码已存在：${input.code.toUpperCase()}`);
      throw error;
    }
    return ok(reply, request, { id, code: input.code.toUpperCase() }, 201);
  });

  app.patch('/parts/:id', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const patch = validate(partPatch, request.body);
    const actor = request.auth!.user;
    const before = db.get<Record<string, unknown>>('SELECT * FROM parts WHERE id = ?', id);
    if (!before) throw errors.notFound('配件不存在');
    db.tx(() => assertCodeWritable(db, 'parts', id, actor, before, patch, request.id));
    return ok(reply, request, { id, updated: true });
  });

  // F（R02）配件多供应商：维护参考价、交期与默认供应商
  const partSupplierSchema = z.object({
    unitPrice: moneyInput.default(0),
    leadDays: z.coerce.number().int().min(0).max(365).default(0),
    isDefault: z.boolean().default(false),
    note: shortText(200, '备注').default('')
  });

  app.get('/parts/:id/suppliers', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const part = db.get<{ id: string }>('SELECT id FROM parts WHERE id = ?', id);
    if (!part) throw errors.notFound('配件不存在');
    const rows = db.all<{
      supplier_id: string;
      name: string;
      active: number;
      unit_price_cents: number;
      lead_days: number;
      is_default: number;
      note: string;
    }>(
      `SELECT ps.supplier_id, s.name, s.active, ps.unit_price_cents, ps.lead_days, ps.is_default, ps.note
       FROM part_suppliers ps JOIN suppliers s ON s.id = ps.supplier_id
       WHERE ps.part_id = ?
       ORDER BY ps.is_default DESC, s.name`,
      id
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        supplierId: row.supplier_id,
        supplierName: row.name,
        supplierActive: row.active === 1,
        unitPriceCents: row.unit_price_cents,
        unitPrice: formatCents(row.unit_price_cents),
        leadDays: row.lead_days,
        isDefault: row.is_default === 1,
        note: row.note
      }))
    });
  });

  app.put('/parts/:id/suppliers/:supplierId', admin, async (request, reply) => {
    const params = validate(
      z.object({ id: z.string().min(1).max(100), supplierId: z.string().min(1).max(100) }),
      request.params
    );
    const input = validate(partSupplierSchema, request.body);
    const actor = request.auth!.user;
    const part = db.get<{ id: string; name: string }>('SELECT id, name FROM parts WHERE id = ?', params.id);
    if (!part) throw errors.notFound('配件不存在');
    const supplier = db.get<{ id: string; name: string; active: number }>(
      'SELECT id, name, active FROM suppliers WHERE id = ?',
      params.supplierId
    );
    if (!supplier) throw errors.notFound('供应商不存在');
    if (supplier.active !== 1) throw errors.validation('供应商已停用，不能建立供应关系', [
      { path: 'supplierId', message: '请先启用供应商' }
    ]);
    const now = nowIso();
    db.tx(() => {
      if (input.isDefault) {
        db.run('UPDATE part_suppliers SET is_default = 0, updated_at = ? WHERE part_id = ? AND is_default = 1', now, part.id);
      }
      const existing = db.get<{ id: string }>(
        'SELECT id FROM part_suppliers WHERE part_id = ? AND supplier_id = ?',
        part.id,
        supplier.id
      );
      if (existing) {
        db.run(
          `UPDATE part_suppliers
           SET unit_price_cents = ?, lead_days = ?, is_default = ?, note = ?, updated_at = ?
           WHERE id = ?`,
          input.unitPrice,
          input.leadDays,
          input.isDefault ? 1 : 0,
          input.note,
          now,
          existing.id
        );
      } else {
        db.run(
          `INSERT INTO part_suppliers(id, part_id, supplier_id, unit_price_cents, lead_days, is_default, note,
                                      created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          newId(),
          part.id,
          supplier.id,
          input.unitPrice,
          input.leadDays,
          input.isDefault ? 1 : 0,
          input.note,
          now,
          now
        );
      }
      writeAudit(db, {
        requestId: request.id,
        actor,
        action: 'PART_SUPPLIER_UPSERT',
        resourceType: 'PART',
        resourceId: part.id,
        result: 'SUCCESS',
        after: {
          supplierId: supplier.id,
          supplierName: supplier.name,
          unitPriceCents: input.unitPrice,
          leadDays: input.leadDays,
          isDefault: input.isDefault
        }
      });
    });
    return ok(reply, request, { partId: part.id, supplierId: supplier.id, saved: true });
  });

  app.delete('/parts/:id/suppliers/:supplierId', admin, async (request, reply) => {
    const params = validate(
      z.object({ id: z.string().min(1).max(100), supplierId: z.string().min(1).max(100) }),
      request.params
    );
    const actor = request.auth!.user;
    const row = db.get<{ id: string }>(
      'SELECT id FROM part_suppliers WHERE part_id = ? AND supplier_id = ?',
      params.id,
      params.supplierId
    );
    if (!row) throw errors.notFound('供应关系不存在');
    db.tx(() => {
      db.run('DELETE FROM part_suppliers WHERE id = ?', row.id);
      writeAudit(db, {
        requestId: request.id,
        actor,
        action: 'PART_SUPPLIER_DELETE',
        resourceType: 'PART',
        resourceId: params.id,
        result: 'SUCCESS',
        before: { supplierId: params.supplierId }
      });
    });
    return ok(reply, request, { partId: params.id, supplierId: params.supplierId, deleted: true });
  });

  app.get('/departments', admin, async (request, reply) => {
    const rows = db.all<Record<string, unknown>>(
      'SELECT * FROM departments ORDER BY category, name'
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        category: row.category,
        active: row.active === 1
      }))
    });
  });

  app.post('/departments', admin, async (request, reply) => {
    const input = validate(departmentCreate, request.body);
    const actor = request.auth!.user;
    const id = newId();
    const code = `DEP-${Date.now().toString(36).toUpperCase()}`;
    db.tx(() => {
      db.run(
        `INSERT INTO departments(id, code, name, category, active, created_at)
         VALUES (?, ?, ?, ?, 1, ?)`,
        id,
        code,
        input.name,
        input.category,
        nowIso()
      );
      writeAudit(db, {
        requestId: request.id,
        actor,
        action: 'DEPARTMENT_CREATE',
        resourceType: 'DEPARTMENT',
        resourceId: id,
        result: 'SUCCESS',
        after: input
      });
    });
    return ok(reply, request, { id, code }, 201);
  });

  app.get('/users', admin, async (request, reply) => {
    const query = validate(
      z.object({
        search: z.string().trim().max(80).optional(),
        role: z.enum(['ADMIN', 'LOGISTICS', 'PRODUCTION', 'QC', 'PACKING']).optional()
      }),
      request.query
    );
    const where: string[] = [];
    const params: string[] = [];
    if (query.search) {
      where.push('(u.username LIKE ? OR u.display_name LIKE ?)');
      params.push(`%${query.search}%`, `%${query.search}%`);
    }
    if (query.role) {
      where.push('u.role = ?');
      params.push(query.role);
    }
    const rows = db.all<Record<string, unknown>>(
      `SELECT u.id, u.username, u.display_name, u.role, u.department_id, u.active, u.created_at,
              u.device_control_enabled,
              d.name AS department_name, d.category AS department_category
       FROM users u LEFT JOIN departments d ON d.id = u.department_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY u.active DESC, u.role, u.created_at`,
      ...params
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        departmentId: row.department_id,
        departmentName: row.department_name,
        departmentCategory: row.department_category,
        active: row.active === 1,
        deviceControlEnabled: row.device_control_enabled === 1,
        createdAt: row.created_at
      }))
    });
  });

  app.post('/users', admin, async (request, reply) => {
    const input = validate(userCreate, request.body);
    const actor = request.auth!.user;
    const department = input.departmentId
      ? db.get<{ id: string; category: string; active: number }>(
          'SELECT id, category, active FROM departments WHERE id = ?',
          input.departmentId
        )
      : null;
    if (input.role === 'ADMIN' && input.departmentId) {
      throw errors.validation('管理员不绑定现场部门', [{ path: 'departmentId', message: '管理员应为空' }]);
    }
    if (input.role !== 'ADMIN') {
      if (!department) throw errors.validation('现场角色必须选择所属部门', [{ path: 'departmentId', message: '请选择部门' }]);
      if (department.active !== 1) throw errors.validation('部门已停用', [{ path: 'departmentId', message: '部门已停用' }]);
      const expected: Record<Exclude<Role, 'ADMIN'>, string> = {
        PRODUCTION: 'PRODUCTION',
        LOGISTICS: 'LOGISTICS',
        QC: 'QC',
        PACKING: 'PACKING'
      };
      if (department.category !== expected[input.role as Exclude<Role, 'ADMIN'>]) {
        throw errors.validation('部门类别与角色不匹配', [{ path: 'departmentId', message: '请选择对应类别的部门' }]);
      }
    }
    const { hash, salt } = hashPassword(input.password, config.authPepper);
    const id = newId();
    try {
      db.tx(() => {
        db.run(
          `INSERT INTO users(id, username, display_name, role, department_id, password_hash, password_salt,
                             is_super_admin, active, session_version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 1, ?, ?)`,
          id,
          input.username.toLowerCase(),
          input.displayName,
          input.role,
          department?.id ?? null,
          hash,
          salt,
          nowIso(),
          nowIso()
        );
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: 'USER_CREATE',
          resourceType: 'USER',
          resourceId: id,
          result: 'SUCCESS',
          after: { username: input.username, displayName: input.displayName, role: input.role }
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw errors.conflict('用户名已存在');
      throw error;
    }
    return ok(reply, request, { id, username: input.username.toLowerCase() }, 201);
  });

  app.patch('/users/:id', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const patch = validate(userPatch, request.body);
    const actor = request.auth!.user;
    const before = db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', id);
    if (!before) throw errors.notFound('员工账号不存在');
    if (id === actor.id && patch.active === false) throw errors.conflict('不能停用当前登录的管理员账号');
    if (patch.active === false) {
      const adminCount = db.get<{ count: number }>(
        "SELECT COUNT(*) AS count FROM users WHERE role = 'ADMIN' AND active = 1 AND id <> ?",
        id
      );
      if (before.role === 'ADMIN' && (adminCount?.count ?? 0) === 0) {
        throw errors.conflict('系统必须保留至少一个启用中的管理员');
      }
    }
    if (patch.departmentId !== undefined) {
      // 允许“管理员改任现场角色”时同时提交部门；仅在仍为管理员时禁止绑定部门。
      if (before.role === 'ADMIN' && (patch.role === undefined || patch.role === 'ADMIN')) {
        throw errors.validation('管理员不绑定现场部门', [{ path: 'departmentId', message: '应为空' }]);
      }
      if (patch.departmentId !== null) {
        const department = db.get<{ id: string; category: string; active: number }>(
          'SELECT id, category, active FROM departments WHERE id = ?',
          patch.departmentId
        );
        if (!department || department.active !== 1) {
          throw errors.validation('部门不存在或已停用', [{ path: 'departmentId', message: '部门不可用' }]);
        }
        if (department.category !== (patch.role ?? before.role)) {
          throw errors.validation('部门类别与员工角色不匹配', [{ path: 'departmentId', message: '请选择对应类别的部门' }]);
        }
      }
    }

    // F（R01）角色变更：校验部门类别、保护最后一个管理员，并强制旧会话失效。
    const nextRole = patch.role ?? (before.role as string);
    if (patch.role !== undefined && patch.role !== before.role) {
      const nextDepartmentId =
        patch.departmentId !== undefined ? patch.departmentId : (before.department_id as string | null);
      if (patch.role === 'ADMIN') {
        if (nextDepartmentId) {
          throw errors.validation('管理员不绑定现场部门', [
            { path: 'departmentId', message: '请先清空部门再变更为管理员' }
          ]);
        }
      } else {
        if (!nextDepartmentId) {
          throw errors.validation('现场角色必须绑定部门', [
            { path: 'departmentId', message: '请同时选择对应类别的部门' }
          ]);
        }
        const department = db.get<{ category: string; active: number }>(
          'SELECT category, active FROM departments WHERE id = ?',
          nextDepartmentId
        );
        if (!department || department.active !== 1) {
          throw errors.validation('部门不存在或已停用', [{ path: 'departmentId', message: '部门不可用' }]);
        }
        if (department.category !== patch.role) {
          throw errors.validation('部门类别与员工角色不匹配', [
            { path: 'departmentId', message: '请选择对应类别的部门' }
          ]);
        }
      }
      if (before.role === 'ADMIN' && patch.role !== 'ADMIN') {
        const adminCount = db.get<{ count: number }>(
          "SELECT COUNT(*) AS count FROM users WHERE role = 'ADMIN' AND active = 1 AND id <> ?",
          id
        );
        if ((adminCount?.count ?? 0) === 0) {
          throw errors.conflict('系统必须保留至少一个启用中的管理员');
        }
      }
    }

    db.tx(() => {
      const sets: string[] = [];
      const params: Array<string | number | null> = [];
      if (patch.displayName !== undefined) {
        sets.push('display_name = ?');
        params.push(patch.displayName);
      }
      if (patch.departmentId !== undefined) {
        sets.push('department_id = ?');
        params.push(patch.departmentId);
      }
      if (patch.active !== undefined) {
        sets.push('active = ?');
        params.push(patch.active ? 1 : 0);
      }
      if (patch.password !== undefined) {
        const { hash, salt } = hashPassword(patch.password, config.authPepper);
        sets.push('password_hash = ?', 'password_salt = ?');
        params.push(hash, salt);
      }
      if (patch.role !== undefined && patch.role !== before.role) {
        sets.push('role = ?');
        params.push(nextRole);
      }
      if (patch.deviceControlEnabled !== undefined) {
        sets.push('device_control_enabled = ?');
        params.push(patch.deviceControlEnabled ? 1 : 0);
      }
      const invalidateSessions =
        patch.active === false ||
        patch.password !== undefined ||
        (patch.role !== undefined && patch.role !== before.role) ||
        (patch.deviceControlEnabled !== undefined && patch.deviceControlEnabled !== (before.device_control_enabled === 1));
      if (invalidateSessions) {
        sets.push('session_version = session_version + 1');
      }
      sets.push('updated_at = ?');
      params.push(nowIso());
      params.push(id);
      db.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...params);
      if (invalidateSessions) {
        db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', nowIso(), id);
      }
      const after = db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', id);
      writeAudit(db, {
        requestId: request.id,
        actor,
        action: 'USER_UPDATE',
        resourceType: 'USER',
        resourceId: id,
        result: 'SUCCESS',
        before,
        after
      });
    });
    return ok(reply, request, { id, updated: true });
  });

  app.post('/users/:id/reject-role-change', admin, async () => {
    throw errors.feature('角色变更请直接使用 PATCH /users/:id 的 role 字段；本端点保留用于兼容旧前端');
  });

  // F（R01）账户生命周期：撤销某账号全部会话（不修改密码）
  app.post('/users/:id/revoke-sessions', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const actor = request.auth!.user;
    const target = db.get<{ id: string; username: string }>('SELECT id, username FROM users WHERE id = ?', id);
    if (!target) throw errors.notFound('员工账号不存在');
    const result = db.run(
      'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
      nowIso(),
      id
    );
    db.run('UPDATE users SET session_version = session_version + 1, updated_at = ? WHERE id = ?', nowIso(), id);
    writeAudit(db, {
      requestId: request.id,
      actor,
      action: 'USER_SESSIONS_REVOKED',
      resourceType: 'USER',
      resourceId: id,
      result: 'SUCCESS',
      after: { username: target.username, revoked: Number(result.changes ?? 0) }
    });
    return ok(reply, request, { id, revoked: Number(result.changes ?? 0) });
  });

  // F（R01）受控设备：查看、登记、撤销
  app.get('/users/:id/devices', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const target = db.get<{ id: string; device_control_enabled: number }>(
      'SELECT id, device_control_enabled FROM users WHERE id = ?',
      id
    );
    if (!target) throw errors.notFound('员工账号不存在');
    const rows = db.all<{
      id: string;
      device_id: string;
      label: string;
      status: string;
      first_seen_at: string;
      last_seen_at: string;
      revoked_at: string | null;
    }>(
      `SELECT id, device_id, label, status, first_seen_at, last_seen_at, revoked_at
       FROM device_bindings WHERE user_id = ? ORDER BY status, last_seen_at DESC`,
      id
    );
    return ok(reply, request, {
      deviceControlEnabled: target.device_control_enabled === 1,
      items: rows.map((row) => ({
        id: row.id,
        deviceId: row.device_id,
        label: row.label,
        status: row.status,
        firstSeenAt: row.first_seen_at,
        lastSeenAt: row.last_seen_at,
        revokedAt: row.revoked_at
      }))
    });
  });

  app.post('/users/:id/devices', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const input = validate(
      z.object({
        deviceId: z.string().trim().min(8, '设备标识至少 8 位').max(128, '设备标识过长'),
        label: z.string().trim().max(40, '设备名称最多 40 字').optional()
      }),
      request.body
    );
    const actor = request.auth!.user;
    const target = db.get<{ id: string; username: string }>('SELECT id, username FROM users WHERE id = ?', id);
    if (!target) throw errors.notFound('员工账号不存在');
    const now = nowIso();
    const existing = db.get<{ id: string; status: string }>(
      'SELECT id, status FROM device_bindings WHERE user_id = ? AND device_id = ?',
      id,
      input.deviceId
    );
    db.tx(() => {
      if (existing) {
        db.run(
          "UPDATE device_bindings SET status = 'ACTIVE', label = ?, last_seen_at = ?, revoked_at = NULL, revoked_by = NULL, created_by = ? WHERE id = ?",
          input.label ?? '',
          now,
          actor.id,
          existing.id
        );
      } else {
        db.run(
          `INSERT INTO device_bindings(id, user_id, device_id, label, status, first_seen_at, last_seen_at, created_by)
           VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
          newId(),
          id,
          input.deviceId,
          input.label ?? '',
          now,
          now,
          actor.id
        );
      }
      writeAudit(db, {
        requestId: request.id,
        actor,
        action: 'DEVICE_REGISTER',
        resourceType: 'USER',
        resourceId: id,
        result: 'SUCCESS',
        after: { username: target.username, deviceId: input.deviceId, label: input.label ?? '' }
      });
    });
    return ok(reply, request, { registered: true });
  });

  app.delete('/users/:id/devices/:deviceId', admin, async (request, reply) => {
    const { id, deviceId } = validate(
      z.object({ id: z.string().min(1), deviceId: z.string().min(1) }),
      request.params
    );
    const actor = request.auth!.user;
    const target = db.get<{ id: string; username: string }>('SELECT id, username FROM users WHERE id = ?', id);
    if (!target) throw errors.notFound('员工账号不存在');
    const binding = db.get<{ id: string }>(
      'SELECT id FROM device_bindings WHERE user_id = ? AND device_id = ?',
      id,
      deviceId
    );
    if (!binding) throw errors.notFound('该设备未登记');
    const now = nowIso();
    db.tx(() => {
      db.run(
        "UPDATE device_bindings SET status = 'REVOKED', revoked_at = ?, revoked_by = ? WHERE id = ?",
        now,
        actor.id,
        binding.id
      );
      // 撤销设备后，立即失效该设备上已有的会话
      db.run(
        'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL',
        now,
        id,
        deviceId
      );
      writeAudit(db, {
        requestId: request.id,
        actor,
        action: 'DEVICE_REVOKE',
        resourceType: 'USER',
        resourceId: id,
        result: 'SUCCESS',
        after: { username: target.username, deviceId }
      });
    });
    return ok(reply, request, { revoked: true });
  });
}

export function actorLabel(request: FastifyRequest): string {
  return request.auth?.user.displayName ?? '未认证';
}
