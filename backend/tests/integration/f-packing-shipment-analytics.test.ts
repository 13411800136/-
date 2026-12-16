import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

/**
 * F 拓展验收（R10 包装多批次/今日累计、R12 十分钟安全撤销、R16 阶段投影、R21 看板分析）。
 */

let env: TestEnv;
let admin = '';
let prod = '';
let qc = '';
let pack = '';
let logistics = '';
let orderId = '';
let taskId = '';

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
  qc = await login(env.app, 'qc');
  pack = await login(env.app, 'pack');
  logistics = await login(env.app, 'logistics');
  const ids = masterIds(env.db);
  const order = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(10),
      note: '包装与撤销验收',
      item: { partId: ids.partId, productName: '包装产品', spec: 'PKG-01', quantity: 5, unitPrice: '40.00' }
    },
    key('pkg-order')
  );
  assert.equal(order.statusCode, 201, order.body);
  orderId = order.json().data.id;
  const item = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', orderId)!;

  const purchase = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    { supplierId: ids.supplierId, item: { orderItemId: item.id, partId: ids.partId, quantity: 5, unitPrice: '3.00' } },
    key('pkg-purchase')
  );
  const purchaseItem = env.db.get<{ id: string }>(
    'SELECT id FROM purchase_items WHERE purchase_order_id = ?',
    purchase.json().data.id
  )!;
  await call(
    env.app,
    logistics,
    'POST',
    `/purchase-items/${purchaseItem.id}/arrivals`,
    { quantity: 5, note: '' },
    key('pkg-arrival')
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
      processName: '装配',
      unitPrice: '2.00',
      dueDate: futureDate(7)
    },
    key('pkg-dispatch')
  );
  taskId = dispatch.json().data.id;
  await call(env.app, prod, 'POST', `/production-orders/${taskId}/feedbacks`, { quantity: 5, note: '' }, key('pkg-feedback'));
  await call(env.app, admin, 'POST', `/orders/${orderId}/dispatch-qc`, {}, key('pkg-qc-dispatch'));
  const qcRecord = await call(
    env.app,
    qc,
    'POST',
    `/production-orders/${taskId}/qc-records`,
    { inspectedQuantity: 5, qualifiedQuantity: 5, unqualifiedQuantity: 0, note: '' },
    key('pkg-qc-record')
  );
  assert.equal(qcRecord.statusCode, 201, qcRecord.body);
  const decision = await call(
    env.app,
    admin,
    'POST',
    `/qc-records/${qcRecord.json().data.id}/decision`,
    { decision: 'PASS', note: '' },
    key('pkg-qc-pass')
  );
  assert.equal(decision.statusCode, 200, decision.body);
  const packingDispatch = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/dispatch-packing`,
    {},
    key('pkg-packing-dispatch')
  );
  assert.equal(packingDispatch.statusCode, 200, packingDispatch.body);
});

after(async () => {
  await env.close();
});

test('R10 包装多批次：批次号递增，今日累计按自然日汇总', async () => {
  const first = await call(
    env.app,
    pack,
    'POST',
    `/orders/${orderId}/packing-records`,
    { quantity: 3, note: '第一批' },
    key('pkg-batch-1')
  );
  assert.equal(first.statusCode, 201, first.body);
  assert.equal(first.json().data.batchNo, 1);

  const second = await call(
    env.app,
    pack,
    'POST',
    `/orders/${orderId}/packing-records`,
    { quantity: 2, note: '第二批' },
    key('pkg-batch-2')
  );
  assert.equal(second.statusCode, 201, second.body);
  assert.equal(second.json().data.batchNo, 2);

  const rows = env.db.all<{ batch_no: number }>(
    'SELECT batch_no FROM packing_records WHERE order_id = ? ORDER BY batch_no',
    orderId
  );
  assert.deepEqual(
    rows.map((row) => row.batch_no),
    [1, 2]
  );

  const today = await call(env.app, admin, 'GET', '/packing/today');
  assert.equal(today.statusCode, 200);
  assert.equal(today.json().data.batches, 2);
  assert.equal(today.json().data.quantity, 5);
  assert.equal(today.json().data.orders, 1);
  const perOrder = today.json().data.perOrder as Array<{ orderId: string; quantity: number; batches: number }>;
  assert.equal(perOrder.find((row) => row.orderId === orderId)?.batchNo ?? perOrder[0]?.batches, 2);
});

test('R12 十分钟撤销：包装仅允许撤销最近一批，撤销后数量回退并留痕', async () => {
  const batches = env.db.all<{ id: string; batch_no: number }>(
    'SELECT id, batch_no FROM packing_records WHERE order_id = ? ORDER BY batch_no',
    orderId
  );
  const firstBatch = batches[0]!;
  // 非最近批次不可撤销
  const rejected = await call(env.app, admin, 'POST', `/packing-records/${firstBatch.id}/void`, {});
  assert.equal(rejected.statusCode, 409, rejected.body);

  const secondBatch = batches[1]!;
  const voided = await call(env.app, admin, 'POST', `/packing-records/${secondBatch.id}/void`, {});
  assert.equal(voided.statusCode, 200, voided.body);
  assert.equal(voided.json().data.quantity, 2);

  const summary = await call(env.app, admin, 'GET', `/orders/${orderId}/packing-summary`);
  assert.equal(summary.json().data.packedQty, 3);

  const timeline = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM order_timeline WHERE order_id = ? AND event_type = 'PACKING_VOIDED'",
    orderId
  );
  assert.equal(timeline?.count, 1);

  // 撤销后重新包装 2 件：按当前最大批次继续编号（撤销的批次号会被复用，文档中已注明）
  const redo = await call(
    env.app,
    pack,
    'POST',
    `/orders/${orderId}/packing-records`,
    { quantity: 2, note: '补包装' },
    key('pkg-batch-3')
  );
  assert.equal(redo.statusCode, 201, redo.body);
  assert.equal(redo.json().data.batchNo, 2);
});

test('R12 十分钟撤销：发货记录撤销后订单从完成回落到待发货', async () => {
  const trigger = await call(env.app, admin, 'POST', `/orders/${orderId}/trigger-shipment`, {}, key('pkg-ship-trigger'));
  assert.equal(trigger.statusCode, 200, trigger.body);

  const shipment = await call(
    env.app,
    logistics,
    'POST',
    `/orders/${orderId}/shipments`,
    { quantity: 5, carrier: '测试快递', trackingNo: 'TEST-001' },
    key('pkg-ship-record')
  );
  assert.equal(shipment.statusCode, 201, shipment.body);
  const completed = env.db.get<{ status: string }>('SELECT status FROM orders WHERE id = ?', orderId);
  assert.equal(completed?.status, 'COMPLETED');

  const voided = await call(env.app, admin, 'POST', `/shipments/${shipment.json().data.id}/void`, {});
  assert.equal(voided.statusCode, 200, voided.body);
  assert.equal(voided.json().data.orderStatus, 'SHIPPING');
  const after = env.db.get<{ status: string }>('SELECT status FROM orders WHERE id = ?', orderId);
  assert.equal(after?.status, 'SHIPPING');

  const timeline = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM order_timeline WHERE order_id = ? AND event_type = 'SHIPMENT_VOIDED'",
    orderId
  );
  assert.equal(timeline?.count, 1);

  // 超过 10 分钟的记录不可撤销：直接改时间模拟
  const again = await call(
    env.app,
    logistics,
    'POST',
    `/orders/${orderId}/shipments`,
    { quantity: 5, carrier: '测试快递', trackingNo: 'TEST-002' },
    key('pkg-ship-record-2')
  );
  assert.equal(again.statusCode, 201, again.body);
  env.db.run(
    "UPDATE shipment_records SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?",
    again.json().data.id
  );
  const expired = await call(env.app, admin, 'POST', `/shipments/${again.json().data.id}/void`, {});
  assert.equal(expired.statusCode, 409, expired.body);
});

test('R16 阶段投影：九阶段耗时、当前阶段、瓶颈与返工次数', async () => {
  const projection = await call(env.app, admin, 'GET', `/orders/${orderId}/stage-projection`);
  assert.equal(projection.statusCode, 200);
  const data = projection.json().data;
  assert.equal(data.stages.length, 9);
  assert.ok(data.stages.every((stage: { key: string }) => typeof stage.key === 'string'));
  assert.equal(data.stages[0].key, 'ORDER');
  assert.equal(data.stages[0].state, 'DONE');
  assert.equal(typeof data.elapsedHours, 'number');
  assert.equal(data.reworkCount, 0);
  assert.ok(Array.isArray(data.stages));
  assert.ok(data.stages.some((stage: { state: string }) => stage.state === 'ACTIVE' || stage.state === 'DONE'));

  const denied = await call(env.app, prod, 'GET', `/orders/${orderId}/stage-projection`);
  assert.equal(denied.statusCode, 403);
});

test('R21 看板分析：时间范围、部门筛选与指标口径', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const analytics = await call(env.app, admin, 'GET', `/dashboard/analytics?from=2000-01-01&to=${today}`);
  assert.equal(analytics.statusCode, 200, analytics.body);
  const data = analytics.json().data;
  assert.ok(data.orders.created >= 1);
  assert.equal(typeof data.orders.onTimeRate, 'number');
  assert.equal(typeof data.orders.avgLeadDays, 'number');
  assert.equal(typeof data.quality.defectRate, 'number');
  assert.equal(data.quality.inspected, 5);
  assert.ok(data.execution.packingQty >= 3);
  assert.ok(Array.isArray(data.departments));
  assert.ok(data.departments.length > 0);

  const ids = masterIds(env.db);
  const filtered = await call(env.app, admin, 'GET', `/dashboard/analytics?departmentId=${ids.departmentId}`);
  assert.equal(filtered.statusCode, 200);
  assert.equal(filtered.json().data.range.departmentId, ids.departmentId);

  const bad = await call(env.app, admin, 'GET', '/dashboard/analytics?from=2026/01/01');
  assert.equal(bad.statusCode, 400);

  const denied = await call(env.app, prod, 'GET', '/dashboard/analytics');
  assert.equal(denied.statusCode, 403);
});
