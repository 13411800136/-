import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

/**
 * F 拓展验收（R17 附件软删除/多层级/清理、R20 通知分类与补执行、R22 异常分类与预计时间）。
 * 全部使用临时隔离库，不写 data/factory.db。
 */

let env: TestEnv;
let admin = '';
let logistics = '';
let orderId = '';
let purchaseOrderId = '';
let productionOrderId = '';

function multipart(filename: string, mime: string, content: Buffer): { payload: Buffer; contentType: string } {
  const boundary = `----ftest${Date.now()}${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return { payload: Buffer.concat([head, content, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');

async function upload(url: string): Promise<string> {
  const form = multipart('drawing.pdf', 'application/pdf', pdf);
  const response = await env.app.inject({
    method: 'POST',
    url: `/api/v1${url}`,
    headers: { cookie: admin, 'content-type': form.contentType },
    payload: form.payload
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().data.id;
}

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  logistics = await login(env.app, 'logistics');
  const ids = masterIds(env.db);
  const order = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(12),
      note: 'F 多层级附件验收',
      item: { partId: ids.partId, productName: '多层级产品', spec: 'ML-01', quantity: 10, unitPrice: '12.00' }
    },
    key('ml-order')
  );
  assert.equal(order.statusCode, 201, order.body);
  orderId = order.json().data.id;
  const orderItem = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', orderId);
  assert.ok(orderItem);

  const purchase = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    {
      supplierId: ids.supplierId,
      item: { orderItemId: orderItem.id, partId: ids.partId, quantity: 10, unitPrice: '2.00' }
    },
    key('ml-purchase')
  );
  assert.equal(purchase.statusCode, 201, purchase.body);
  purchaseOrderId = purchase.json().data.id;

  const purchaseItem = env.db.get<{ id: string }>(
    'SELECT id FROM purchase_items WHERE purchase_order_id = ?',
    purchaseOrderId
  );
  assert.ok(purchaseItem);
  const arrival = await call(
    env.app,
    logistics,
    'POST',
    `/purchase-items/${purchaseItem.id}/arrivals`,
    { quantity: 10, note: '验收到货' },
    key('ml-arrival')
  );
  assert.ok([200, 201].includes(arrival.statusCode), arrival.body);

  const production = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/production-orders`,
    {
      orderItemId: orderItem.id,
      departmentId: ids.departmentId,
      quantity: 10,
      processName: '机加工',
      unitPrice: '1.20',
      dueDate: futureDate(8)
    },
    key('ml-production')
  );
  assert.equal(production.statusCode, 201, production.body);
  productionOrderId = production.json().data.id;
});

after(async () => {
  await env.close();
});

test('R17 附件软删除：列表隐藏、下载 404、重复删除幂等、审计留痕', async () => {
  const attachmentId = await upload(`/orders/${orderId}/attachments`);

  const before = await call(env.app, admin, 'GET', `/orders/${orderId}/attachments`);
  assert.equal(before.statusCode, 200);
  assert.equal(before.json().data.items.length, 1);

  const denied = await call(env.app, logistics, 'DELETE', `/attachments/${attachmentId}`);
  assert.equal(denied.statusCode, 403);

  const deleted = await call(env.app, admin, 'DELETE', `/attachments/${attachmentId}`);
  assert.equal(deleted.statusCode, 200);
  assert.equal(deleted.json().data.deleted, true);

  const after = await call(env.app, admin, 'GET', `/orders/${orderId}/attachments`);
  assert.equal(after.json().data.items.length, 0);

  const download = await env.app.inject({
    method: 'GET',
    url: `/api/v1/attachments/${attachmentId}/download`,
    headers: { cookie: admin }
  });
  assert.equal(download.statusCode, 404);

  const again = await call(env.app, admin, 'DELETE', `/attachments/${attachmentId}`);
  assert.equal(again.statusCode, 200);
  assert.equal(again.json().data.alreadyDeleted, true);

  const audit = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'ATTACHMENT_DELETE' AND resource_id = ?",
    attachmentId
  );
  assert.equal(audit?.count, 1);
});

test('R17 多层级附件：订单 / 采购单 / 生产任务各自独立', async () => {
  const orderAttachment = await upload(`/orders/${orderId}/attachments`);
  const purchaseAttachment = await upload(`/purchase-orders/${purchaseOrderId}/attachments`);
  const productionAttachment = await upload(`/production-orders/${productionOrderId}/attachments`);

  const orderList = await call(env.app, admin, 'GET', `/orders/${orderId}/attachments`);
  const purchaseList = await call(env.app, admin, 'GET', `/purchase-orders/${purchaseOrderId}/attachments`);
  const productionList = await call(env.app, admin, 'GET', `/production-orders/${productionOrderId}/attachments`);

  assert.equal(orderList.json().data.items.length, 1);
  assert.equal(purchaseList.json().data.items.length, 1);
  assert.equal(productionList.json().data.items.length, 1);
  assert.equal(orderList.json().data.items[0].id, orderAttachment);
  assert.equal(purchaseList.json().data.items[0].id, purchaseAttachment);
  assert.equal(productionList.json().data.items[0].id, productionAttachment);

  // 采购/生产附件也归属同一订单，便于订单级追溯
  const owners = env.db.all<{ owner_type: string; order_id: string }>(
    'SELECT owner_type, order_id FROM attachments WHERE id IN (?, ?, ?)',
    orderAttachment,
    purchaseAttachment,
    productionAttachment
  );
  assert.equal(owners.length, 3);
  assert.ok(owners.every((row) => row.order_id === orderId));
});

test('R17 清理策略：超过保留期的软删除附件按天清除，元数据保留 purged_at', async () => {
  const attachmentId = await upload(`/orders/${orderId}/attachments`);
  await call(env.app, admin, 'DELETE', `/attachments/${attachmentId}`);

  const cleanup = await call(env.app, admin, 'POST', '/attachments/cleanup', { olderThanDays: 0 });
  assert.equal(cleanup.statusCode, 200, cleanup.body);
  assert.ok(cleanup.json().data.purged >= 1);

  const row = env.db.get<{ purged_at: string | null }>(
    'SELECT purged_at FROM attachments WHERE id = ?',
    attachmentId
  );
  assert.ok(row?.purged_at, '应写入 purged_at 供追溯');

  const download = await env.app.inject({
    method: 'GET',
    url: `/api/v1/attachments/${attachmentId}/download`,
    headers: { cookie: admin }
  });
  assert.equal(download.statusCode, 404);

  // 未到期的不应被清除
  const freshId = await upload(`/orders/${orderId}/attachments`);
  await call(env.app, admin, 'DELETE', `/attachments/${freshId}`);
  const keep = await call(env.app, admin, 'POST', '/attachments/cleanup', { olderThanDays: 30 });
  const fresh = env.db.get<{ purged_at: string | null }>('SELECT purged_at FROM attachments WHERE id = ?', freshId);
  assert.equal(fresh?.purged_at, null);
  assert.ok(keep.statusCode === 200);
});

test('R20 通知分类筛选与补执行不重复', async () => {
  const me = await call(env.app, admin, 'GET', '/auth/me');
  const adminId = me.json().data.user.id;
  const insert = env.db.run.bind(env.db);
  const now = new Date().toISOString();
  insert(
    `INSERT INTO notifications(id, recipient_id, event_type, category, title, body, resource_type, resource_id,
                               dedupe_key, read_at, created_at)
     VALUES ('n-due', ?, 'DUE_SOON', 'DUE', '交期提醒', '测试', 'ORDER', ?, 'test-due', NULL, ?)`,
    adminId,
    orderId,
    now
  );
  insert(
    `INSERT INTO notifications(id, recipient_id, event_type, category, title, body, resource_type, resource_id,
                               dedupe_key, read_at, created_at)
     VALUES ('n-biz', ?, 'ORDER_CREATED', 'BUSINESS', '建单通知', '测试', 'ORDER', ?, 'test-biz', NULL, ?)`,
    adminId,
    orderId,
    now
  );

  const due = await call(env.app, admin, 'GET', '/notifications?category=DUE');
  assert.equal(due.statusCode, 200);
  assert.ok(due.json().data.items.every((item: { category: string }) => item.category === 'DUE'));
  assert.ok(due.json().data.items.some((item: { id: string }) => item.id === 'n-due'));

  const biz = await call(env.app, admin, 'GET', '/notifications?category=BUSINESS');
  assert.ok(biz.json().data.items.every((item: { category: string }) => item.category === 'BUSINESS'));

  const counts = due.json().data.categoryCounts as Array<{ category: string; count: number }>;
  assert.ok(counts.some((row) => row.category === 'DUE'));

  // 补执行：连续读取两次，当天同一订单的交期提醒不重复
  const first = await call(env.app, admin, 'GET', '/notifications?category=DUE');
  const second = await call(env.app, admin, 'GET', '/notifications?category=DUE');
  const countDue = (payload: { data: { items: Array<{ eventType: string; resourceId: string }> } }) =>
    payload.data.items.filter((item) => item.eventType === 'DUE_SOON' && item.resourceId === orderId).length;
  assert.equal(countDue(first.json()), countDue(second.json()));
});

test('R22 异常：分类筛选、预计处理时间与超期标记', async () => {
  const me = await call(env.app, admin, 'GET', '/auth/me');
  const adminId = me.json().data.user.id;
  const now = new Date().toISOString();
  env.db.run(
    `INSERT INTO tablet_exceptions(id, order_id, production_order_id, category, description, status,
                                   reporter_id, created_at)
     VALUES ('ex-1', ?, NULL, 'MATERIAL', '物料短缺', 'OPEN', ?, ?)`,
    orderId,
    adminId,
    now
  );
  env.db.run(
    `INSERT INTO tablet_exceptions(id, order_id, production_order_id, category, description, status,
                                   reporter_id, created_at)
     VALUES ('ex-2', ?, NULL, 'EQUIPMENT', '设备停机', 'OPEN', ?, ?)`,
    orderId,
    adminId,
    now
  );

  const filtered = await call(env.app, admin, 'GET', '/exceptions?category=MATERIAL');
  assert.equal(filtered.statusCode, 200);
  assert.equal(filtered.json().data.items.length, 1);
  assert.equal(filtered.json().data.items[0].id, 'ex-1');
  assert.equal(filtered.json().data.items[0].categoryLabel, '物料');

  const eta = futureDate(3);
  const etaIso = new Date(`${eta}T10:00:00+08:00`).toISOString();
  const acknowledged = await call(
    env.app,
    admin,
    'POST',
    '/exceptions/ex-1/acknowledge',
    { note: '已联系供应商', etaAt: etaIso },
    key('ex-eta')
  );
  assert.equal(acknowledged.statusCode, 200, acknowledged.body);
  assert.equal(acknowledged.json().data.etaAt, etaIso);

  const list = await call(env.app, admin, 'GET', '/exceptions?category=MATERIAL');
  const item = list.json().data.items[0];
  assert.equal(item.etaAt, etaIso);
  assert.equal(item.status, 'ACKNOWLEDGED');
  assert.equal(item.etaOverdue, false);

  // 非法时间被拒绝
  const bad = await call(
    env.app,
    admin,
    'POST',
    '/exceptions/ex-2/acknowledge',
    { note: '', etaAt: '不是时间' },
    key('ex-bad-eta')
  );
  assert.equal(bad.statusCode, 400);

  // 上报人收到带预计时间的通知
  const notified = env.db.get<{ body: string }>(
    "SELECT body FROM notifications WHERE event_type = 'EXCEPTION_ACKNOWLEDGED' AND resource_id = ?",
    orderId
  );
  assert.ok(notified?.body.includes('预计处理时间'));
});
