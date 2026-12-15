import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

/**
 * F（R09）质检混合处置验收：按数量拆分返工/报废、20% 阈值、返工关联原单，且保留整条模式。
 */

let env: TestEnv;
let admin = '';
let qc = '';
let orderId = '';
let taskId = '';

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  qc = await login(env.app, 'qc');
  const ids = masterIds(env.db);
  const order = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(15),
      note: '混合处置验收',
      item: { partId: ids.partId, productName: '混合处置产品', spec: 'MIX-01', quantity: 10, unitPrice: '20.00' }
    },
    key('mix-order')
  );
  assert.equal(order.statusCode, 201, order.body);
  orderId = order.json().data.id;
  const item = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', orderId);
  assert.ok(item);

  const purchase = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    { supplierId: ids.supplierId, item: { orderItemId: item.id, partId: ids.partId, quantity: 10, unitPrice: '3.00' } },
    key('mix-purchase')
  );
  const purchaseItem = env.db.get<{ id: string }>(
    'SELECT id FROM purchase_items WHERE purchase_order_id = ?',
    purchase.json().data.id
  );
  const arrival = await call(
    env.app,
    await login(env.app, 'logistics'),
    'POST',
    `/purchase-items/${purchaseItem!.id}/arrivals`,
    { quantity: 10, note: '混合处置到货' },
    key('mix-arrival')
  );
  assert.ok([200, 201].includes(arrival.statusCode), arrival.body);

  const dispatch = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/production-orders`,
    {
      orderItemId: item.id,
      departmentId: ids.departmentId,
      quantity: 10,
      processName: '冲压',
      unitPrice: '2.00',
      dueDate: futureDate(10)
    },
    key('mix-dispatch')
  );
  assert.equal(dispatch.statusCode, 201, dispatch.body);
  taskId = dispatch.json().data.id;
  const feedback = await call(
    env.app,
    await login(env.app, 'prod'),
    'POST',
    `/production-orders/${taskId}/feedbacks`,
    { quantity: 10, note: '完成 10 件' },
    key('mix-feedback')
  );
  assert.ok([200, 201].includes(feedback.statusCode), feedback.body);

  const qcDispatch = await call(env.app, admin, 'POST', `/orders/${orderId}/dispatch-qc`, {}, key('mix-qc-dispatch'));
  assert.equal(qcDispatch.statusCode, 200, qcDispatch.body);
});

after(async () => {
  await env.close();
});

test('R09 质检记录：不合格率超过 20% 自动标记阈值', async () => {
  const record = await call(
    env.app,
    qc,
    'POST',
    `/production-orders/${taskId}/qc-records`,
    { inspectedQuantity: 10, qualifiedQuantity: 7, unqualifiedQuantity: 3, note: '3 件毛刺' },
    key('mix-qc-record')
  );
  assert.equal(record.statusCode, 201, record.body);
  const qcId = record.json().data.id;
  assert.equal(record.json().data.thresholdExceeded, true);

  const row = env.db.get<{ threshold_exceeded: number }>('SELECT threshold_exceeded FROM qc_records WHERE id = ?', qcId);
  assert.equal(row?.threshold_exceeded, 1);

  const notified = env.db.get<{ title: string }>(
    "SELECT title FROM notifications WHERE event_type = 'QC_RECORDED' ORDER BY created_at DESC LIMIT 1"
  );
  assert.match(notified?.title ?? '', /20%/);
});

test('R09 混合处置：数量拆分、生成返工任务并关联原单、订单退回生产', async () => {
  const qcRow = env.db.get<{ id: string }>('SELECT id FROM qc_records WHERE production_order_id = ?', taskId);
  assert.ok(qcRow);
  const qcId = qcRow.id;

  // 拆分不守恒被拒绝
  const invalid = await call(
    env.app,
    qc,
    'POST',
    `/qc-records/${qcId}/mixed-disposition`,
    { reworkQuantity: 1, scrapQuantity: 1, note: '' },
    key('mix-invalid')
  );
  assert.equal(invalid.statusCode, 400, invalid.body);

  const disposeKey = key('mix-dispose');
  const disposed = await call(
    env.app,
    qc,
    'POST',
    `/qc-records/${qcId}/mixed-disposition`,
    { reworkQuantity: 2, scrapQuantity: 1, note: '2 件返工，1 件报废' },
    disposeKey
  );
  assert.equal(disposed.statusCode, 200, disposed.body);
  assert.equal(disposed.json().data.mode, 'MIXED');

  const record = env.db.get<{ mixed_disposition: number; rework_qty: number; scrap_qty: number; decision: string | null }>(
    'SELECT mixed_disposition, rework_qty, scrap_qty, decision FROM qc_records WHERE id = ?',
    qcId
  );
  assert.equal(record?.mixed_disposition, 1);
  assert.equal(record?.rework_qty, 2);
  assert.equal(record?.scrap_qty, 1);
  assert.equal(record?.decision, null, '混合模式不写整条决策');

  const reworkTask = env.db.get<{
    id: string;
    quantity: number;
    source_qc_id: string;
    source_production_order_id: string;
    process_name: string;
  }>(
    'SELECT id, quantity, source_qc_id, source_production_order_id, process_name FROM production_orders WHERE source_qc_id = ?',
    qcId
  );
  assert.ok(reworkTask, '应生成返工任务');
  assert.equal(reworkTask.quantity, 2);
  assert.equal(reworkTask.source_production_order_id, taskId);
  assert.match(reworkTask.process_name, /^返工·/);

  const order = env.db.get<{ status: string }>('SELECT status FROM orders WHERE id = ?', orderId);
  assert.equal(order?.status, 'IN_PRODUCTION', '放行 7 件不足 10 件，应退回生产');

  // 同键重放返回原结果；新键再次处置应冲突
  const again = await call(
    env.app,
    qc,
    'POST',
    `/qc-records/${qcId}/mixed-disposition`,
    { reworkQuantity: 2, scrapQuantity: 1, note: '2 件返工，1 件报废' },
    disposeKey
  );
  assert.equal(again.statusCode, 200);
  assert.equal(again.headers['idempotent-replayed'], 'true');
  const conflict = await call(
    env.app,
    qc,
    'POST',
    `/qc-records/${qcId}/mixed-disposition`,
    { reworkQuantity: 2, scrapQuantity: 1, note: '' },
    key('mix-dispose-new-key')
  );
  assert.equal(conflict.statusCode, 409, conflict.body);
});

test('R09 兼容整条模式：整条处置接口仍可用且不产生混合字段', async () => {
  // 另一张订单走整条 REWORK 流程
  const ids = masterIds(env.db);
  const created = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(15),
      note: '整条模式回归',
      item: { partId: ids.partId, productName: '整条产品', spec: 'WHOLE-01', quantity: 4, unitPrice: '10.00' }
    },
    key('whole-order')
  );
  const wholeOrderId = created.json().data.id;
  const item = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', wholeOrderId)!;
  const purchase = await call(
    env.app,
    admin,
    'POST',
    `/orders/${wholeOrderId}/purchase-orders`,
    { supplierId: ids.supplierId, item: { orderItemId: item.id, partId: ids.partId, quantity: 4, unitPrice: '3.00' } },
    key('whole-purchase')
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
    { quantity: 4, note: '' },
    key('whole-arrival')
  );
  const dispatch = await call(
    env.app,
    admin,
    'POST',
    `/orders/${wholeOrderId}/production-orders`,
    {
      orderItemId: item.id,
      departmentId: ids.departmentId,
      quantity: 4,
      processName: '磨削',
      unitPrice: '1.50',
      dueDate: futureDate(9)
    },
    key('whole-dispatch')
  );
  await call(
    env.app,
    await login(env.app, 'prod'),
    'POST',
    `/production-orders/${dispatch.json().data.id}/feedbacks`,
    { quantity: 4, note: '' },
    key('whole-feedback')
  );
  await call(env.app, admin, 'POST', `/orders/${wholeOrderId}/dispatch-qc`, {}, key('whole-qc-dispatch'));

  const record = await call(
    env.app,
    qc,
    'POST',
    `/production-orders/${dispatch.json().data.id}/qc-records`,
    { inspectedQuantity: 4, qualifiedQuantity: 3, unqualifiedQuantity: 1, note: '' },
    key('whole-record')
  );
  assert.equal(record.statusCode, 201, record.body);
  const qcId = record.json().data.id;

  const decision = await call(
    env.app,
    admin,
    'POST',
    `/qc-records/${qcId}/decision`,
    { decision: 'REWORK', note: '整条返工' },
    key('whole-decision')
  );
  assert.equal(decision.statusCode, 200, decision.body);
  assert.equal(decision.json().data.decision, 'REWORK');

  const row = env.db.get<{ decision: string; mixed_disposition: number; rework_qty: number | null }>(
    'SELECT decision, mixed_disposition, rework_qty FROM qc_records WHERE id = ?',
    qcId
  );
  assert.equal(row?.decision, 'REWORK');
  assert.equal(row?.mixed_disposition, 0);
  assert.equal(row?.rework_qty, null);
});
