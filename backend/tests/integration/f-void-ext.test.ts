import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

/**
 * F（R12）十分钟安全撤销扩展：到货、生产反馈、质检三类记录。
 */

let env: TestEnv;
let admin = '';
let logistics = '';
let prod = '';
let qc = '';
let ids: ReturnType<typeof masterIds>;
let seq = 0;
const nk = (prefix: string) => key(`${prefix}-${(seq += 1)}`);

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  logistics = await login(env.app, 'logistics');
  prod = await login(env.app, 'prod');
  qc = await login(env.app, 'qc');
  ids = masterIds(env.db);
});

after(async () => {
  await env.close();
});

async function createOrder(quantity: number, label: string): Promise<{ orderId: string; itemId: string }> {
  const order = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(14),
      note: label,
      item: { partId: ids.partId, productName: label, spec: 'VOID-01', quantity, unitPrice: '20.00' }
    },
    nk('void-order')
  );
  const orderId = order.json().data.id;
  const itemId = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', orderId)!.id;
  return { orderId, itemId };
}

async function createPurchase(orderId: string, itemId: string, quantity: number, label: string): Promise<string> {
  const purchase = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    {
      supplierId: ids.supplierId,
      item: { orderItemId: itemId, partId: ids.partId, quantity, unitPrice: '3.00' }
    },
    nk('void-purchase')
  );
  return env.db.get<{ id: string }>(
    'SELECT id FROM purchase_items WHERE purchase_order_id = ?',
    purchase.json().data.id
  )!.id;
}

async function arrive(purchaseItemId: string, quantity: number, label: string): Promise<string> {
  const response = await call(
    env.app,
    logistics,
    'POST',
    `/purchase-items/${purchaseItemId}/arrivals`,
    { quantity, note: '' },
    nk('void-arrival')
  );
  return response.json().data.id;
}

test('到货撤销：只能撤销最近一条，且订单未进入生产', async () => {
  const { orderId, itemId } = await createOrder(5, '到货撤销');
  const purchaseItemId = await createPurchase(orderId, itemId, 5, 'arrival');
  const first = await arrive(purchaseItemId, 2, 'a1');
  const second = await arrive(purchaseItemId, 1, 'a2');

  const nonLatest = await call(env.app, admin, 'POST', `/arrivals/${first}/void`, {});
  assert.equal(nonLatest.statusCode, 409);

  const latest = await call(env.app, admin, 'POST', `/arrivals/${second}/void`, {});
  assert.equal(latest.statusCode, 200);
  assert.equal(latest.json().data.arrivedAfter, 2);

  const afterVoid = await call(env.app, admin, 'POST', `/arrivals/${first}/void`, {});
  assert.equal(afterVoid.statusCode, 200);
  assert.equal(afterVoid.json().data.arrivedAfter, 0);
});

test('到货撤销：订单进入生产后拒绝', async () => {
  const { orderId, itemId } = await createOrder(3, '到货后生产');
  const purchaseItemId = await createPurchase(orderId, itemId, 3, 'arrival2');
  const arrivalId = await arrive(purchaseItemId, 3, 'b1');
  await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/production-orders`,
    {
      orderItemId: itemId,
      departmentId: ids.departmentId,
      quantity: 3,
      processName: '车削',
      unitPrice: '2.00',
      dueDate: futureDate(9)
    },
    nk('void-dispatch-arrival')
  );
  const blocked = await call(env.app, admin, 'POST', `/arrivals/${arrivalId}/void`, {});
  assert.equal(blocked.statusCode, 409);
});

test('生产反馈撤销：最近一条可撤销，进入质检后拒绝', async () => {
  const { orderId, itemId } = await createOrder(4, '反馈撤销');
  const purchaseItemId = await createPurchase(orderId, itemId, 4, 'feedback');
  await arrive(purchaseItemId, 4, 'c1');
  const dispatch = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/production-orders`,
    {
      orderItemId: itemId,
      departmentId: ids.departmentId,
      quantity: 4,
      processName: '铣削',
      unitPrice: '2.00',
      dueDate: futureDate(9)
    },
    nk('void-dispatch-feedback')
  );
  const taskId = dispatch.json().data.id;

  const feedback = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/feedbacks`,
    { quantity: 2, note: '' },
    nk('void-feedback-1')
  );
  const feedbackId = feedback.json().data.id;
  const voided = await call(env.app, admin, 'POST', `/production-feedbacks/${feedbackId}/void`, {});
  assert.equal(voided.statusCode, 200);
  assert.equal(voided.json().data.producedAfter, 0);

  const again = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/feedbacks`,
    { quantity: 4, note: '' },
    nk('void-feedback-2')
  );
  const latestFeedbackId = again.json().data.id;

  const qcDispatch = await call(env.app, admin, 'POST', `/orders/${orderId}/dispatch-qc`, {}, nk('void-qc-dispatch'));
  assert.equal(qcDispatch.statusCode, 200);

  const blocked = await call(env.app, admin, 'POST', `/production-feedbacks/${latestFeedbackId}/void`, {});
  assert.equal(blocked.statusCode, 409);
});

test('质检撤销：未处置可撤销，已处置拒绝', async () => {
  const { orderId, itemId } = await createOrder(4, '质检撤销');
  const purchaseItemId = await createPurchase(orderId, itemId, 4, 'qc');
  await arrive(purchaseItemId, 4, 'd1');
  const dispatch = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/production-orders`,
    {
      orderItemId: itemId,
      departmentId: ids.departmentId,
      quantity: 4,
      processName: '装配',
      unitPrice: '2.00',
      dueDate: futureDate(9)
    },
    nk('void-dispatch-qc')
  );
  const taskId = dispatch.json().data.id;
  await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/feedbacks`,
    { quantity: 4, note: '' },
    nk('void-qc-feedback')
  );
  await call(env.app, admin, 'POST', `/orders/${orderId}/dispatch-qc`, {}, nk('void-qc-dispatch-2'));

  const record = await call(
    env.app,
    qc,
    'POST',
    `/production-orders/${taskId}/qc-records`,
    { inspectedQuantity: 4, qualifiedQuantity: 4, unqualifiedQuantity: 0, note: '' },
    nk('void-qc-record')
  );
  const qcId = record.json().data.id;

  const voided = await call(env.app, admin, 'POST', `/qc-records/${qcId}/void`, {});
  assert.equal(voided.statusCode, 200);

  const reRecord = await call(
    env.app,
    qc,
    'POST',
    `/production-orders/${taskId}/qc-records`,
    { inspectedQuantity: 4, qualifiedQuantity: 4, unqualifiedQuantity: 0, note: '' },
    nk('void-qc-record-2')
  );
  const secondId = reRecord.json().data.id;
  const decided = await call(
    env.app,
    admin,
    'POST',
    `/qc-records/${secondId}/decision`,
    { decision: 'PASS', note: '' },
    nk('void-qc-decision')
  );
  assert.equal(decided.statusCode, 200);

  const blocked = await call(env.app, admin, 'POST', `/qc-records/${secondId}/void`, {});
  assert.equal(blocked.statusCode, 409);
});

test('非管理员不能撤销任何记录', async () => {
  const { orderId, itemId } = await createOrder(2, '权限校验');
  const purchaseItemId = await createPurchase(orderId, itemId, 2, 'perm');
  const arrivalId = await arrive(purchaseItemId, 1, 'e1');
  const response = await call(env.app, prod, 'POST', `/arrivals/${arrivalId}/void`, {});
  assert.equal(response.statusCode, 403);
});
