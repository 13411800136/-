import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

/**
 * F（R07）生产扩展验收：超量授权、任意顺序回流、工艺档案。
 */

let env: TestEnv;
let admin = '';
let prod = '';
let orderId = '';
let taskId = '';
let departmentId = '';

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
  const ids = masterIds(env.db);
  departmentId = ids.departmentId;
  const order = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(14),
      note: '生产扩展验收',
      item: { partId: ids.partId, productName: '生产扩展产品', spec: 'PRD-01', quantity: 5, unitPrice: '18.00' }
    },
    key('prod-order')
  );
  orderId = order.json().data.id;
  const item = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', orderId)!;
  const purchase = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    { supplierId: ids.supplierId, item: { orderItemId: item.id, partId: ids.partId, quantity: 5, unitPrice: '2.00' } },
    key('prod-purchase')
  );
  const purchaseItem = env.db.get<{ id: string }>(
    'SELECT id FROM purchase_items WHERE purchase_order_id = ?',
    purchase.json().data.id
  )!;
  await call(
    env.app,
    await login(env.app, 'logistics'),
    'POST',
    `/purchase-items/${purchaseItem.id}/arrivals`,
    { quantity: 5, note: '' },
    key('prod-arrival')
  );
  const dispatch = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/production-orders`,
    {
      orderItemId: item.id,
      departmentId: ids.departmentId,
      quantity: 5,
      processName: '铣削',
      unitPrice: '2.00',
      dueDate: futureDate(9)
    },
    key('prod-dispatch')
  );
  taskId = dispatch.json().data.id;
});

after(async () => {
  await env.close();
});

test('R07 超量授权：未授权拒绝超量反馈，授权后允许到上限', async () => {
  const denied = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/feedbacks`,
    { quantity: 7, note: '超量尝试' },
    key('overrun-denied')
  );
  assert.equal(denied.statusCode, 409, denied.body);
  assert.equal(denied.json().error.code, 'QUANTITY_EXCEEDED');

  const forbidden = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/overrun-authorize`,
    { extraQuantity: 2, reason: '客户追加' },
    key('overrun-forbidden')
  );
  assert.equal(forbidden.statusCode, 403);

  const authorized = await call(
    env.app,
    admin,
    'POST',
    `/production-orders/${taskId}/overrun-authorize`,
    { extraQuantity: 2, reason: '客户追加 2 件' },
    key('overrun-authorize')
  );
  assert.equal(authorized.statusCode, 200, authorized.body);
  assert.equal(authorized.json().data.overrunExtra, 2);
  assert.equal(authorized.json().data.limit, 7);

  const allowed = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/feedbacks`,
    { quantity: 7, note: '含超量 2 件' },
    key('overrun-feedback')
  );
  assert.equal(allowed.statusCode, 201, allowed.body);

  const audit = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'PRODUCTION_OVERRUN_AUTHORIZE'"
  );
  assert.equal(audit?.count, 1);
});

test('R07 工艺档案：写入参数并可按任务回溯，现场角色限本部门', async () => {
  const created = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/process-records`,
    { processName: '铣削', parameters: { 转速: 1200, 进给: '0.15mm/r' }, note: '首件确认' },
    key('process-record')
  );
  assert.equal(created.statusCode, 201, created.body);

  const list = await call(env.app, prod, 'GET', `/production-orders/${taskId}/process-records`);
  assert.equal(list.statusCode, 200);
  const items = list.json().data.items as Array<{
    processName: string;
    parameters: Record<string, string | number>;
    operatorName: string;
    note: string;
  }>;
  assert.equal(items.length, 1);
  assert.equal(items[0].processName, '铣削');
  assert.equal(items[0].parameters['转速'], 1200);
  assert.equal(items[0].note, '首件确认');

  const qcUser = await login(env.app, 'qc');
  const denied = await call(env.app, qcUser, 'GET', `/production-orders/${taskId}/process-records`);
  assert.equal(denied.statusCode, 403);
});

test('R07 任意顺序回流：可回流到任意生产部门并记录原因', async () => {
  const department = env.db.get<{ id: string; name: string }>(
    "SELECT id, name FROM departments WHERE category = 'PRODUCTION' AND active = 1 AND id <> ? LIMIT 1",
    departmentId
  );
  if (!department) {
    // 只有一个生产部门时回流到原部门，仍应成功
    const same = await call(
      env.app,
      admin,
      'POST',
      `/orders/${orderId}/reflow-production`,
      { departmentId, quantity: 2, processName: '复磨', reason: '尺寸复检不符', dueDate: futureDate(5) },
      key('reflow-same')
    );
    assert.equal(same.statusCode, 201, same.body);
    return;
  }

  const reflow = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/reflow-production`,
    {
      departmentId: department.id,
      quantity: 2,
      processName: '复磨',
      reason: '尺寸复检不符',
      dueDate: futureDate(5)
    },
    key('reflow')
  );
  assert.equal(reflow.statusCode, 201, reflow.body);
  const reflowId = reflow.json().data.id;

  const row = env.db.get<{ is_reflow: number; reflow_reason: string; quantity: number }>(
    'SELECT is_reflow, reflow_reason, quantity FROM production_orders WHERE id = ?',
    reflowId
  );
  assert.equal(row?.is_reflow, 1);
  assert.equal(row?.reflow_reason, '尺寸复检不符');
  assert.equal(row?.quantity, 2);

  const timeline = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM order_timeline WHERE event_type = 'PRODUCTION_REFLOW' AND order_id = ?",
    orderId
  );
  assert.equal(timeline?.count, 1);

  // 现场角色只能向本部门回流
  const otherDepartment = env.db.get<{ id: string }>(
    "SELECT id FROM departments WHERE category = 'PRODUCTION' AND active = 1 AND id <> ? LIMIT 1",
    departmentId
  );
  if (otherDepartment) {
    const denied = await call(
      env.app,
      prod,
      'POST',
      `/orders/${orderId}/reflow-production`,
      {
        departmentId: otherDepartment.id,
        quantity: 1,
        processName: '回流',
        reason: '跨部门尝试',
        dueDate: futureDate(3)
      },
      key('reflow-denied')
    );
    assert.equal(denied.statusCode, 403);
  }
});
