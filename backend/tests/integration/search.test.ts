import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

let env: TestEnv;
let admin = '';
let prod = '';
let ids: ReturnType<typeof masterIds>;

before(async () => {
  env = await createTestEnv();
  ids = masterIds(env.db);
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
});

after(async () => {
  await env.close();
});

let seq = 0;

async function createOrder(productName: string): Promise<{ id: string; orderNo: string }> {
  seq += 1;
  const created = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(10),
      item: { productName, quantity: 1, unitPrice: '10.00' }
    },
    key(`search-order-${seq}`)
  );
  assert.equal(created.statusCode, 201, created.body);
  return { id: created.json().data.id, orderNo: created.json().data.orderNo };
}

test('全局搜索可按订单号、客户、产品命中订单', async () => {
  const order = await createOrder('搜索验证铝合金外壳');

  const byNo = await call(env.app, admin, 'GET', `/search?q=${encodeURIComponent(order.orderNo)}`);
  assert.equal(byNo.statusCode, 200, byNo.body);
  assert.equal(byNo.json().data.orders.length, 1);
  assert.equal(byNo.json().data.orders[0].orderNo, order.orderNo);
  assert.equal(byNo.json().data.orders[0].productName.includes('搜索验证铝合金外壳'), true);

  const byProduct = await call(env.app, admin, 'GET', '/search?q=搜索验证铝合金');
  assert.equal(byProduct.statusCode, 200);
  assert.equal(byProduct.json().data.orders.length, 1);

  const byCustomer = await call(env.app, admin, 'GET', '/search?q=华东');
  assert.equal(byCustomer.statusCode, 200);
  assert.equal(byCustomer.json().data.orders.length >= 1, true);

  // 不返回价格字段
  const serialized = JSON.stringify(byNo.json().data);
  assert.equal(serialized.includes('unitPrice'), false);
  assert.equal(serialized.includes('profit'), false);
});

test('全局搜索覆盖客户与配件', async () => {
  const customer = env.db.get<{ name: string; code: string }>("SELECT name, code FROM customers WHERE id = ?", ids.customerId)!;
  const customerHit = await call(env.app, admin, 'GET', `/search?q=${encodeURIComponent(customer.code)}`);
  assert.equal(customerHit.statusCode, 200, customerHit.body);
  assert.equal(customerHit.json().data.customers[0].code, customer.code);

  const part = env.db.get<{ name: string; code: string }>("SELECT name, code FROM parts WHERE id = ?", ids.partId)!;
  const partHit = await call(env.app, admin, 'GET', `/search?q=${encodeURIComponent(part.code)}`);
  assert.equal(partHit.statusCode, 200, partHit.body);
  assert.equal(partHit.json().data.parts[0].code, part.code);
});

test('已删除订单不出现在搜索结果，归档订单仍可检索', async () => {
  const order = await createOrder('搜索结果删除验证');
  await call(env.app, admin, 'POST', `/orders/${order.id}/withdraw`, { reason: '搜索测试' }, key('search-withdraw'));
  await call(env.app, admin, 'DELETE', `/orders/${order.id}`, undefined, key('search-delete'));

  const afterDelete = await call(env.app, admin, 'GET', `/search?q=${encodeURIComponent(order.orderNo)}`);
  assert.equal(afterDelete.statusCode, 200);
  assert.equal(afterDelete.json().data.orders.length, 0);

  const archived = await createOrder('搜索归档验证产品');
  env.db.run('UPDATE orders SET archived_at = ? WHERE id = ?', new Date().toISOString(), archived.id);
  const archivedHit = await call(env.app, admin, 'GET', `/search?q=${encodeURIComponent(archived.orderNo)}`);
  assert.equal(archivedHit.statusCode, 200);
  assert.equal(archivedHit.json().data.orders.length, 1);
});

test('搜索入参校验与权限', async () => {
  const empty = await call(env.app, admin, 'GET', '/search?q=');
  assert.equal(empty.statusCode, 400);

  const tooLong = await call(env.app, admin, 'GET', `/search?q=${'a'.repeat(61)}`);
  assert.equal(tooLong.statusCode, 400);

  const forbidden = await call(env.app, prod, 'GET', '/search?q=SO');
  assert.equal(forbidden.statusCode, 403);
});