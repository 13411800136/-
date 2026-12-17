import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, login, type TestEnv } from '../helpers.js';

/**
 * F（R01）受控设备：登记、撤销、登录拦截与旧会话失效。
 */

let env: TestEnv;
let admin = '';
let prodId = '';
let prodDepartmentId = '';
const DEVICE_A = 'device-aaaa-1111-2222';
const DEVICE_B = 'device-bbbb-3333-4444';

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  const row = env.db.get<{ id: string; department_id: string }>(
    "SELECT id, department_id FROM users WHERE username = 'prod'"
  )!;
  prodId = row.id;
  prodDepartmentId = row.department_id;
});

after(async () => {
  await env.close();
});

test('生产端待接订单返回 departmentId，前端接单不再误报未绑定部门', async () => {
  const prod = await login(env.app, 'prod');
  const response = await call(env.app, prod, 'GET', '/tablet/production/ready-orders');
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.departmentId, prodDepartmentId);
});

test('受控设备：未登记设备登录被拒绝，登记后放行', async () => {
  const patched = await call(env.app, admin, 'PATCH', `/users/${prodId}`, { deviceControlEnabled: true });
  assert.equal(patched.statusCode, 200);

  const missing = await env.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { 'content-type': 'application/json' },
    payload: { username: 'prod', password: 'Demo@2026' }
  });
  assert.equal(missing.statusCode, 403);
  assert.equal(missing.json().error.details.deviceIdRequired, true);

  const untrusted = await env.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { 'content-type': 'application/json', 'x-device-id': DEVICE_A },
    payload: { username: 'prod', password: 'Demo@2026' }
  });
  assert.equal(untrusted.statusCode, 403);
  assert.equal(untrusted.json().error.details.deviceId, DEVICE_A);

  const list = await call(env.app, admin, 'GET', `/users/${prodId}/devices`);
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().data.deviceControlEnabled, true);
  assert.equal(list.json().data.items.length, 0);

  const registered = await call(env.app, admin, 'POST', `/users/${prodId}/devices`, {
    deviceId: DEVICE_A,
    label: '车间平板 A'
  });
  assert.equal(registered.statusCode, 200);

  const allowed = await login(env.app, 'prod', 'Demo@2026', DEVICE_A);
  const me = await call(env.app, allowed, 'GET', '/auth/me');
  assert.equal(me.statusCode, 200);

  const listed = await call(env.app, admin, 'GET', `/users/${prodId}/devices`);
  assert.equal(listed.json().data.items.length, 1);
  assert.equal(listed.json().data.items[0].label, '车间平板 A');
  assert.equal(listed.json().data.items[0].status, 'ACTIVE');
});

test('撤销设备后该设备不能登录，已有会话立即失效', async () => {
  const deviceCookie = await login(env.app, 'prod', 'Demo@2026', DEVICE_A);
  const beforeRevoke = await call(env.app, deviceCookie, 'GET', '/auth/me');
  assert.equal(beforeRevoke.statusCode, 200);

  const revoked = await call(env.app, admin, 'DELETE', `/users/${prodId}/devices/${DEVICE_A}`);
  assert.equal(revoked.statusCode, 200);

  const afterRevoke = await call(env.app, deviceCookie, 'GET', '/auth/me');
  assert.equal(afterRevoke.statusCode, 401);

  const blocked = await env.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { 'content-type': 'application/json', 'x-device-id': DEVICE_A },
    payload: { username: 'prod', password: 'Demo@2026' }
  });
  assert.equal(blocked.statusCode, 403);

  const audit = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM audit_logs WHERE action IN ('DEVICE_REGISTER','DEVICE_REVOKE')"
  );
  assert.ok((audit?.count ?? 0) >= 2);
});

test('重新登记已撤销设备可恢复；关闭受控后任意设备可登录', async () => {
  const reRegistered = await call(env.app, admin, 'POST', `/users/${prodId}/devices`, {
    deviceId: DEVICE_A,
    label: '车间平板 A（重登记）'
  });
  assert.equal(reRegistered.statusCode, 200);
  await login(env.app, 'prod', 'Demo@2026', DEVICE_A);

  // 其他设备仍被拒绝
  const otherDevice = await env.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { 'content-type': 'application/json', 'x-device-id': DEVICE_B },
    payload: { username: 'prod', password: 'Demo@2026' }
  });
  assert.equal(otherDevice.statusCode, 403);

  const disabled = await call(env.app, admin, 'PATCH', `/users/${prodId}`, { deviceControlEnabled: false });
  assert.equal(disabled.statusCode, 200);

  const free = await login(env.app, 'prod', 'Demo@2026', DEVICE_B);
  const me = await call(env.app, free, 'GET', '/auth/me');
  assert.equal(me.statusCode, 200);
});

test('非管理员不能管理他人受控设备', async () => {
  const prod = await login(env.app, 'prod');
  const response = await call(env.app, prod, 'GET', `/users/${prodId}/devices`);
  assert.equal(response.statusCode, 403);
});
