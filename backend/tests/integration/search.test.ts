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
  await call(env.app, admin, 'POST', `/orders/${order.id}/cancel`, { reason: '搜索测试' }, key('search-cancel'));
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

test('搜索入参校验与登录要求', async () => {
  const empty = await call(env.app, admin, 'GET', '/search?q=');
  assert.equal(empty.statusCode, 400);

  const tooLong = await call(env.app, admin, 'GET', `/search?q=${'a'.repeat(61)}`);
  assert.equal(tooLong.statusCode, 400);

  const anonymous = await call(env.app, null, 'GET', '/search?q=SO');
  assert.equal(anonymous.statusCode, 401);
});

test('现场角色只搜索职责范围内的订单，且不返回客户/配件', async () => {
  const inScope = await createOrder('生产范围命中产品');
  const outOfScope = await createOrder('生产范围之外产品');
  const item = env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', inScope.id)!;
  const adminId = env.db.get<{ id: string }>("SELECT id FROM users WHERE username = 'admin'")!;
  env.db.run(
    `INSERT INTO production_orders
       (id, order_id, order_item_id, department_id, assignee_id, process_name, quantity, unit_price_cents, price_visible, due_date, created_by, created_at)
     VALUES (?, ?, ?, ?, NULL, '范围测试工序', 1, 0, 0, ?, ?, ?)`,
    crypto.randomUUID(),
    inScope.id,
    item.id,
    ids.departmentId,
    futureDate(10),
    adminId.id,
    new Date().toISOString()
  );
  env.db.run("UPDATE orders SET status = 'IN_PRODUCTION' WHERE id = ?", inScope.id);

  const scoped = await call(env.app, prod, 'GET', `/search?q=${encodeURIComponent(inScope.orderNo)}`);
  assert.equal(scoped.statusCode, 200, scoped.body);
  assert.equal(scoped.json().data.orders.length, 1);
  assert.equal(scoped.json().data.scope, 'PRODUCTION');

  const hidden = await call(env.app, prod, 'GET', `/search?q=${encodeURIComponent(outOfScope.orderNo)}`);
  assert.equal(hidden.statusCode, 200);
  assert.equal(hidden.json().data.orders.length, 0);

  const otherDepartment = await login(env.app, 'prod2');
  const otherScoped = await call(env.app, otherDepartment, 'GET', `/search?q=${encodeURIComponent(inScope.orderNo)}`);
  assert.equal(otherScoped.statusCode, 200);
  assert.equal(otherScoped.json().data.orders.length, 0);

  const customer = env.db.get<{ code: string }>("SELECT code FROM customers WHERE id = ?", ids.customerId)!;
  const master = await call(env.app, prod, 'GET', `/search?q=${encodeURIComponent(customer.code)}`);
  assert.equal(master.statusCode, 200);
  assert.equal(master.json().data.customers.length, 0);
  assert.equal(master.json().data.parts.length, 0);

  const adminView = await call(env.app, admin, 'GET', `/search?q=${encodeURIComponent(inScope.orderNo)}`);
  assert.equal(adminView.statusCode, 200);
  assert.equal(adminView.json().data.orders.length, 1);
  assert.equal(adminView.json().data.scope, 'ADMIN');
});