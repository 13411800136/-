import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

/**
 * F 补全第二批验收：R01 角色变更与会话撤销、R23 审计检索/导出/保留策略。
 */

let env: TestEnv;
let admin = '';
let prod = '';
let prodUserId = '';
let orderId = '';

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
  const ids = masterIds(env.db);
  prodUserId = ids.productionUserId;
  const order = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(9),
      note: 'F 账户与审计验收',
      item: { partId: ids.partId, productName: '审计产品', spec: 'AUD-01', quantity: 3, unitPrice: '5.00' }
    },
    key('acc-order')
  );
  assert.equal(order.statusCode, 201, order.body);
  orderId = order.json().data.id;
});

after(async () => {
  await env.close();
});

test('R01 角色变更：校验部门、强制旧会话失效、审计留痕', async () => {
  const me = await call(env.app, prod, 'GET', '/auth/me');
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().data.user.role, 'PRODUCTION');

  // 现场角色必须绑定部门
  const missingDepartment = await call(env.app, admin, 'PATCH', `/users/${prodUserId}`, { role: 'QC' });
  assert.ok([400, 409].includes(missingDepartment.statusCode), missingDepartment.body);

  const qcDepartment = env.db.get<{ id: string }>(
    "SELECT id FROM departments WHERE category = 'QC' AND active = 1 LIMIT 1"
  );
  assert.ok(qcDepartment, '种子数据中应存在品控部门');

  const changed = await call(env.app, admin, 'PATCH', `/users/${prodUserId}`, {
    role: 'QC',
    departmentId: qcDepartment.id
  });
  assert.equal(changed.statusCode, 200, changed.body);

  // 旧会话立即失效
  const afterChange = await call(env.app, prod, 'GET', '/auth/me');
  assert.equal(afterChange.statusCode, 401);

  const row = env.db.get<{ role: string; department_id: string }>(
    'SELECT role, department_id FROM users WHERE id = ?',
    prodUserId
  );
  assert.equal(row?.role, 'QC');
  assert.equal(row?.department_id, qcDepartment.id);

  const audit = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'USER_UPDATE' AND resource_id = ?",
    prodUserId
  );
  assert.ok((audit?.count ?? 0) >= 1);
});

test('R01 保护最后一个管理员：不能把唯一管理员改成现场角色', async () => {
  const me = await call(env.app, admin, 'GET', '/auth/me');
  const adminId = me.json().data.user.id;
  const department = env.db.get<{ id: string }>(
    "SELECT id FROM departments WHERE category = 'PRODUCTION' AND active = 1 LIMIT 1"
  );
  const rejected = await call(env.app, admin, 'PATCH', `/users/${adminId}`, {
    role: 'PRODUCTION',
    departmentId: department?.id
  });
  assert.equal(rejected.statusCode, 409, rejected.body);
  const stillAdmin = env.db.get<{ role: string }>('SELECT role FROM users WHERE id = ?', adminId);
  assert.equal(stillAdmin?.role, 'ADMIN');
});

test('R01 会话撤销接口：撤销后旧会话失效，且不修改密码', async () => {
  // 角色变更不等于改密：原密码仍可登录
  const fresh = await login(env.app, 'prod');
  const alive = await call(env.app, fresh, 'GET', '/auth/me');
  assert.equal(alive.statusCode, 200);

  const revoked = await call(env.app, admin, 'POST', `/users/${prodUserId}/revoke-sessions`, {});
  assert.equal(revoked.statusCode, 200, revoked.body);
  assert.ok(revoked.json().data.revoked >= 1);

  const afterRevoke = await call(env.app, fresh, 'GET', '/auth/me');
  assert.equal(afterRevoke.statusCode, 401);
});

test('R23 审计检索：按操作者、动作前缀、时间范围组合筛选', async () => {
  const byActor = await call(env.app, admin, 'GET', '/audit-logs?actor=管理员');
  assert.equal(byActor.statusCode, 200);
  assert.ok(byActor.json().data.items.length > 0);
  assert.ok(byActor.json().data.items.every((item: { actorName: string }) => item.actorName.includes('管理员')));

  const byAction = await call(env.app, admin, 'GET', '/audit-logs?action=ORDER');
  assert.equal(byAction.statusCode, 200);
  assert.ok(byAction.json().data.items.every((item: { action: string }) => item.action.startsWith('ORDER')));

  const from = new Date(Date.now() - 86_400_000).toISOString();
  const byTime = await call(env.app, admin, 'GET', `/audit-logs?from=${encodeURIComponent(from)}`);
  assert.ok(byTime.json().data.items.length > 0);

  const future = new Date(Date.now() + 86_400_000).toISOString();
  const empty = await call(env.app, admin, 'GET', `/audit-logs?from=${encodeURIComponent(future)}`);
  assert.equal(empty.json().data.items.length, 0);

  const denied = await call(env.app, await login(env.app, 'logistics'), 'GET', '/audit-logs');
  assert.equal(denied.statusCode, 403);
});

test('R23 审计导出：CSV 与 XLSX 为真实文件且与筛选同口径', async () => {
  const csv = await call(env.app, admin, 'GET', '/audit-logs/export?format=csv&action=ORDER');
  assert.equal(csv.statusCode, 200);
  assert.match(String(csv.headers['content-type']), /text\/csv/);
  assert.match(String(csv.headers['content-disposition']), /\.csv/);
  const text = csv.rawPayload.toString('utf8');
  assert.ok(text.charCodeAt(0) === 0xfeff, 'CSV 应带 BOM 以便 Excel 正确识别中文');
  assert.ok(text.includes('ORDER_CREATE'));

  const xlsx = await call(env.app, admin, 'GET', '/audit-logs/export?format=xlsx');
  assert.equal(xlsx.statusCode, 200);
  assert.match(String(xlsx.headers['content-type']), /spreadsheetml/);
  assert.equal(xlsx.rawPayload.subarray(0, 2).toString('binary'), 'PK');

  const denied = await call(env.app, await login(env.app, 'qc'), 'GET', '/audit-logs/export');
  assert.equal(denied.statusCode, 403);
});

test('R23 保留策略：查询统计、最小保留期校验与清理审计', async () => {
  const policy = await call(env.app, admin, 'GET', '/audit-logs/retention');
  assert.equal(policy.statusCode, 200);
  assert.ok(policy.json().data.retentionDays >= 30);
  assert.ok(policy.json().data.total > 0);
  assert.equal(typeof policy.json().data.expired, 'number');

  const tooShort = await call(env.app, admin, 'POST', '/audit-logs/cleanup', { olderThanDays: 7 });
  assert.equal(tooShort.statusCode, 400);

  const cleanup = await call(env.app, admin, 'POST', '/audit-logs/cleanup', { olderThanDays: 365 });
  assert.equal(cleanup.statusCode, 200, cleanup.body);
  assert.equal(cleanup.json().data.deleted, 0, '新建数据不应被 365 天策略清理');

  const audit = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'AUDIT_CLEANUP'"
  );
  assert.equal(audit?.count, 1);

  // 订单仍可用，说明清理没有误删业务数据
  const detail = await call(env.app, admin, 'GET', `/orders/${orderId}`);
  assert.equal(detail.statusCode, 200);
});
