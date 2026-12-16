import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

/**
 * F（R02）多供应商验收：维护供应关系、默认供应商唯一、采购自动带出、鉴权。
 */

let env: TestEnv;
let admin = '';
let prod = '';
let orderId = '';
let partId = '';
let supplierA = '';
let supplierB = '';

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
  const ids = masterIds(env.db);
  partId = ids.partId;
  supplierA = ids.supplierId;
  const second = await call(env.app, admin, 'POST', '/suppliers', {
    code: 'SUP-R02-2',
    name: '第二供应商',
    contact: '李四'
  });
  assert.equal(second.statusCode, 201, second.body);
  supplierB = second.json().data.id;

  const order = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(12),
      note: '多供应商验收',
      item: { partId: ids.partId, productName: '供应关系产品', spec: 'SUP-01', quantity: 5, unitPrice: '20.00' }
    },
    key('sup-order')
  );
  assert.equal(order.statusCode, 201, order.body);
  orderId = order.json().data.id;
});

after(async () => {
  await env.close();
});

test('R02 供应关系：新增、更新、默认唯一与删除', async () => {
  const first = await call(env.app, admin, 'PUT', `/parts/${partId}/suppliers/${supplierA}`, {
    unitPrice: '12.50',
    leadDays: 7,
    isDefault: true,
    note: '主供'
  });
  assert.equal(first.statusCode, 200, first.body);

  const second = await call(env.app, admin, 'PUT', `/parts/${partId}/suppliers/${supplierB}`, {
    unitPrice: '11.80',
    leadDays: 10,
    isDefault: true,
    note: '备选'
  });
  assert.equal(second.statusCode, 200, second.body);

  const listed = await call(env.app, admin, 'GET', `/parts/${partId}/suppliers`);
  assert.equal(listed.statusCode, 200);
  const items = listed.json().data.items as Array<{
    supplierId: string;
    unitPrice: string;
    leadDays: number;
    isDefault: boolean;
  }>;
  assert.equal(items.length, 2);
  const defaults = items.filter((item) => item.isDefault);
  assert.equal(defaults.length, 1, '默认供应商必须唯一');
  assert.equal(defaults[0]?.supplierId, supplierB);
  assert.equal(defaults[0]?.leadDays, 10);

  // 重复 PUT 是更新而不是新增
  const updated = await call(env.app, admin, 'PUT', `/parts/${partId}/suppliers/${supplierB}`, {
    unitPrice: '10.00',
    leadDays: 5,
    isDefault: true,
    note: '调价'
  });
  assert.equal(updated.statusCode, 200);
  const again = await call(env.app, admin, 'GET', `/parts/${partId}/suppliers`);
  const updatedItem = (again.json().data.items as Array<{ supplierId: string; unitPrice: string }>).find(
    (item) => item.supplierId === supplierB
  );
  assert.equal(updatedItem?.unitPrice, '10.00');

  // 配件列表带出默认供应商，供采购弹窗自动填充
  const parts = await call(env.app, admin, 'GET', '/parts');
  const part = (parts.json().data.items as Array<{ id: string; defaultSupplier: { id: string; unitPriceCents: number } | null }>).find(
    (item) => item.id === partId
  );
  assert.equal(part?.defaultSupplier?.id, supplierB);
  assert.equal(part?.defaultSupplier?.unitPriceCents, 1000);

  const denied = await call(env.app, prod, 'GET', `/parts/${partId}/suppliers`);
  assert.equal(denied.statusCode, 403);

  const removed = await call(env.app, admin, 'DELETE', `/parts/${partId}/suppliers/${supplierA}`);
  assert.equal(removed.statusCode, 200);
  const remaining = await call(env.app, admin, 'GET', `/parts/${partId}/suppliers`);
  assert.equal((remaining.json().data.items as unknown[]).length, 1);
});

test('R02 采购建单：未指定供应商时使用默认供应商，指定时以指定为准', async () => {
  const item = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', orderId)!;
  const automatic = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    { item: { orderItemId: item.id, partId, quantity: 5, unitPrice: '10.00' } },
    key('sup-purchase-auto')
  );
  assert.equal(automatic.statusCode, 201, automatic.body);
  const purchase = env.db.get<{ supplier_id: string }>(
    'SELECT supplier_id FROM purchase_orders WHERE order_id = ?',
    orderId
  );
  assert.equal(purchase?.supplier_id, supplierB, '应使用默认供应商');

  // 另一张订单显式指定供应商
  const ids = masterIds(env.db);
  const order2 = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(10),
      note: '显式供应商',
      item: { partId, productName: '显式供应商产品', spec: 'SUP-02', quantity: 3, unitPrice: '15.00' }
    },
    key('sup-order-2')
  );
  const order2Id = order2.json().data.id;
  const item2 = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', order2Id)!;
  const explicit = await call(
    env.app,
    admin,
    'POST',
    `/orders/${order2Id}/purchase-orders`,
    { supplierId: supplierA, item: { orderItemId: item2.id, partId, quantity: 3, unitPrice: '12.00' } },
    key('sup-purchase-explicit')
  );
  assert.equal(explicit.statusCode, 201, explicit.body);
  const explicitRow = env.db.get<{ supplier_id: string }>(
    'SELECT supplier_id FROM purchase_orders WHERE order_id = ?',
    order2Id
  );
  assert.equal(explicitRow?.supplier_id, supplierA);
});
