import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import ExcelJS from 'exceljs';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';

let env: TestEnv;
let admin = '';
let prod = '';
let logistics = '';
let qc = '';
let ids: ReturnType<typeof masterIds>;

before(async () => {
  env = await createTestEnv();
  ids = masterIds(env.db);
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
  logistics = await login(env.app, 'logistics');
  qc = await login(env.app, 'qc');
});

after(async () => {
  await env.close();
});

let seq = 0;
let taskSeq = 0;

async function createOrder(quantity = 10, unitPrice = '10.00'): Promise<string> {
  seq += 1;
  const created = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(10),
      item: { productName: `审计修复验证 ${seq}`, quantity, unitPrice }
    },
    key(`audit-order-${seq}`)
  );
  assert.equal(created.statusCode, 201, created.body);
  return created.json().data.id;
}

async function orderItemId(orderId: string): Promise<string> {
  return env.db.get<{ id: string }>('SELECT id FROM order_items WHERE order_id = ?', orderId)!.id;
}

async function purchaseAndArrive(orderId: string, quantity = 10): Promise<void> {
  const purchase = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    { supplierId: ids.supplierId, item: { partId: ids.partId, quantity, unitPrice: '1.00' } },
    key(`audit-po-${orderId}`)
  );
  assert.equal(purchase.statusCode, 201, purchase.body);
  const arrival = await call(
    env.app,
    logistics,
    'POST',
    `/purchase-items/${purchase.json().data.purchaseItemId}/arrivals`,
    { quantity },
    key(`audit-arrival-${orderId}`)
  );
  assert.equal(arrival.statusCode, 201, arrival.body);
}

async function dispatchProduction(orderId: string, quantity: number, processName = '生产'): Promise<string> {
  taskSeq += 1;
  const task = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/production-orders`,
    {
      orderItemId: await orderItemId(orderId),
      departmentId: ids.departmentId,
      processName,
      quantity,
      unitPrice: '0.50',
      dueDate: futureDate(5),
      priceVisible: false
    },
    key(`audit-task-${taskSeq}`)
  );
  assert.equal(task.statusCode, 201, task.body);
  return task.json().data.id;
}

test('撤回进行中订单后：现场队列不再出现、写入被拒绝、利润展示已发生成本', async () => {
  const orderId = await createOrder(10);
  await purchaseAndArrive(orderId, 10);
  const taskId = await dispatchProduction(orderId, 10);
  const feedback = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/feedbacks`,
    { quantity: 10 },
    key('audit-feedback')
  );
  assert.equal(feedback.statusCode, 201, feedback.body);

  const withdraw = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/withdraw`,
    { reason: '客户取消（测试）' },
    key('audit-withdraw')
  );
  assert.equal(withdraw.statusCode, 200, withdraw.body);

  const queue = await call(env.app, prod, 'GET', '/tablet/production/my-tasks');
  assert.equal(queue.statusCode, 200);
  assert.equal(queue.json().data.tasks.some((task: { orderId: string }) => task.orderId === orderId), false);

  const blocked = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${taskId}/feedbacks`,
    { quantity: 1 },
    key('audit-feedback-after-withdraw')
  );
  assert.equal(blocked.statusCode, 409, blocked.body);

  const profit = await call(env.app, admin, 'GET', `/orders/${orderId}/profit`);
  assert.equal(profit.statusCode, 200, profit.body);
  assert.equal(profit.json().data.sales, '100.00');
  assert.equal(profit.json().data.purchaseCost, '10.00');
  assert.equal(profit.json().data.productionCost, '5.00');
  assert.match(profit.json().data.scopeNote, /不计入看板/);
});

test('订单导出与列表同口径：排除删除/归档，支持已撤销筛选', async () => {
  const activeId = await createOrder(1);
  const activeNo = env.db.get<{ order_no: string }>('SELECT order_no FROM orders WHERE id = ?', activeId)!.order_no;

  const cancelledId = await createOrder(1);
  const cancelledNo = env.db.get<{ order_no: string }>('SELECT order_no FROM orders WHERE id = ?', cancelledId)!.order_no;
  const cancelled = await call(
    env.app,
    admin,
    'POST',
    `/orders/${cancelledId}/cancel`,
    { reason: '导出筛选验证' },
    key('audit-cancel-export')
  );
  assert.equal(cancelled.statusCode, 200, cancelled.body);

  const archivedId = await createOrder(1);
  const archivedNo = env.db.get<{ order_no: string }>('SELECT order_no FROM orders WHERE id = ?', archivedId)!.order_no;
  env.db.run('UPDATE orders SET archived_at = ? WHERE id = ?', new Date().toISOString(), archivedId);

  const deletedId = await createOrder(1);
  const deletedNo = env.db.get<{ order_no: string }>('SELECT order_no FROM orders WHERE id = ?', deletedId)!.order_no;
  await call(env.app, admin, 'POST', `/orders/${deletedId}/cancel`, { reason: '删除验证' }, key('audit-cancel-delete'));
  const deleted = await call(env.app, admin, 'DELETE', `/orders/${deletedId}`, undefined, key('audit-delete'));
  assert.equal(deleted.statusCode, 200, deleted.body);

  async function readOrderNumbers(url: string): Promise<{ numbers: string[]; statuses: string[] }> {
    const response = await call(env.app, admin, 'GET', url);
    assert.equal(response.statusCode, 200, response.body);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(response.rawPayload);
    const sheet = workbook.getWorksheet('订单列表');
    assert.ok(sheet);
    const numbers: string[] = [];
    const statuses: string[] = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      numbers.push(String(row.getCell(1).value ?? ''));
      statuses.push(String(row.getCell(9).value ?? ''));
    });
    return { numbers, statuses };
  }

  const normal = await readOrderNumbers('/exports/orders.xlsx');
  assert.ok(normal.numbers.includes(activeNo));
  assert.equal(normal.numbers.includes(cancelledNo), false);
  assert.equal(normal.numbers.includes(archivedNo), false);
  assert.equal(normal.numbers.includes(deletedNo), false);

  const cancelledExport = await readOrderNumbers('/exports/orders.xlsx?status=CANCELLED');
  assert.ok(cancelledExport.numbers.includes(cancelledNo));
  assert.equal(cancelledExport.numbers.includes(activeNo), false);
  const cancelledRowIndex = cancelledExport.numbers.indexOf(cancelledNo);
  assert.equal(cancelledExport.statuses[cancelledRowIndex], '已撤销');
});

test('金额小数超过两位、跨订单采购明细和未知字段都会被拒绝', async () => {
  const badMoney = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(10),
      item: { productName: '非法金额验证', quantity: 1, unitPrice: 12.345 }
    },
    key('audit-bad-money')
  );
  assert.equal(badMoney.statusCode, 400, badMoney.body);

  const first = await createOrder(1);
  const second = await createOrder(1);
  const firstItem = await orderItemId(first);

  const crossOrder = await call(
    env.app,
    admin,
    'POST',
    `/orders/${second}/purchase-orders`,
    { supplierId: ids.supplierId, item: { orderItemId: firstItem, partId: ids.partId, quantity: 1, unitPrice: '1.00' } },
    key('audit-cross-order')
  );
  assert.equal(crossOrder.statusCode, 400, crossOrder.body);

  const unknownField = await call(
    env.app,
    admin,
    'POST',
    `/orders/${second}/purchase-orders`,
    { supplierId: ids.supplierId, item: { partId: ids.partId, quantity: 1, unitPrice: '1.00', itemId: 'other' } },
    key('audit-unknown-field')
  );
  assert.equal(unknownField.statusCode, 400, unknownField.body);
});

test('R22 异常上报按职责范围校验，管理员受理/解决后上报人可读结论', async () => {
  const orderId = await createOrder(1);
  await purchaseAndArrive(orderId, 1);

  const report = await call(env.app, logistics, 'POST', '/tablet/exceptions', {
    orderId,
    category: 'MATERIAL',
    description: '采购单到货包装破损，请管理员确认。'
  });
  assert.equal(report.statusCode, 201, report.body);
  const exceptionId = report.json().data.id;

  const outOfScope = await call(env.app, qc, 'POST', '/tablet/exceptions', {
    orderId,
    category: 'QUALITY',
    description: '质检不应在采购阶段上报该订单。'
  });
  assert.equal(outOfScope.statusCode, 404, outOfScope.body);

  const ack = await call(
    env.app,
    admin,
    'POST',
    `/exceptions/${exceptionId}/acknowledge`,
    { note: '已联系供应商' },
    key('audit-ex-ack')
  );
  assert.equal(ack.statusCode, 200, ack.body);
  const resolve = await call(
    env.app,
    admin,
    'POST',
    `/exceptions/${exceptionId}/resolve`,
    { note: '供应商补发并复检完成' },
    key('audit-ex-resolve')
  );
  assert.equal(resolve.statusCode, 200, resolve.body);

  const own = await call(env.app, logistics, 'GET', '/tablet/exceptions');
  const row = own.json().data.items.find((item: { id: string }) => item.id === exceptionId);
  assert.equal(row.statusLabel, '已解决');
  assert.equal(row.resolutionNote, '供应商补发并复检完成');
});

test('多任务质检先返工不会锁死其他未决策记录', async () => {
  const orderId = await createOrder(10);
  await purchaseAndArrive(orderId, 10);
  const taskA = await dispatchProduction(orderId, 6, '前段');
  const taskB = await dispatchProduction(orderId, 4, '后段');
  await call(env.app, prod, 'POST', `/production-orders/${taskA}/feedbacks`, { quantity: 6 }, key('audit-multi-fa'));
  await call(env.app, prod, 'POST', `/production-orders/${taskB}/feedbacks`, { quantity: 4 }, key('audit-multi-fb'));
  const dispatch = await call(env.app, admin, 'POST', `/orders/${orderId}/dispatch-qc`, {}, key('audit-multi-qcd'));
  assert.equal(dispatch.statusCode, 200, dispatch.body);

  const recordA = await call(
    env.app,
    qc,
    'POST',
    `/production-orders/${taskA}/qc-records`,
    { inspectedQuantity: 6, qualifiedQuantity: 5, unqualifiedQuantity: 1 },
    key('audit-multi-qca')
  );
  const recordB = await call(
    env.app,
    qc,
    'POST',
    `/production-orders/${taskB}/qc-records`,
    { inspectedQuantity: 4, qualifiedQuantity: 4, unqualifiedQuantity: 0 },
    key('audit-multi-qcb')
  );
  assert.equal(recordA.statusCode, 201, recordA.body);
  assert.equal(recordB.statusCode, 201, recordB.body);

  const rework = await call(
    env.app,
    admin,
    'POST',
    `/qc-records/${recordA.json().data.id}/decision`,
    { decision: 'REWORK', note: '返工 1 件' },
    key('audit-multi-rework')
  );
  assert.equal(rework.statusCode, 200, rework.body);
  assert.equal(rework.json().data.orderStatus, 'PENDING_QC');

  const pass = await call(
    env.app,
    admin,
    'POST',
    `/qc-records/${recordB.json().data.id}/decision`,
    { decision: 'PASS' },
    key('audit-multi-pass')
  );
  assert.equal(pass.statusCode, 200, pass.body);
  assert.equal(pass.json().data.orderStatus, 'IN_PRODUCTION');
});

test('批量删除只允许已撤销/已完成订单，混合条件整批不执行', async () => {
  const deletedA = await createOrder(1);
  const deletedB = await createOrder(1);
  await call(env.app, admin, 'POST', `/orders/${deletedA}/cancel`, { reason: '批量删除 A' }, key('batch-del-cancel-a'));
  await call(env.app, admin, 'POST', `/orders/${deletedB}/cancel`, { reason: '批量删除 B' }, key('batch-del-cancel-b'));

  const ok = await call(
    env.app,
    admin,
    'POST',
    '/orders/batch/delete',
    { orderIds: [deletedA, deletedB] },
    key('batch-delete-ok')
  );
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().data.count, 2);
  assert.equal((await call(env.app, admin, 'GET', `/orders/${deletedA}`)).statusCode, 404);
  assert.equal((await call(env.app, admin, 'GET', `/orders/${deletedB}`)).statusCode, 404);

  const active = await createOrder(1);
  const cancelled = await createOrder(1);
  await call(env.app, admin, 'POST', `/orders/${cancelled}/cancel`, { reason: '混合批量删除' }, key('batch-del-cancel-c'));
  const rejected = await call(
    env.app,
    admin,
    'POST',
    '/orders/batch/delete',
    { orderIds: [active, cancelled] },
    key('batch-delete-rejected')
  );
  assert.equal(rejected.statusCode, 409, rejected.body);
  assert.equal((await call(env.app, admin, 'GET', `/orders/${cancelled}`)).statusCode, 200);
  assert.equal((await call(env.app, admin, 'GET', `/orders/${active}`)).statusCode, 200);
});

test('审计写入失败会回滚采购业务，同键重试成功一次', async () => {
  const orderId = await createOrder(1);
  env.db.exec(`
    CREATE TRIGGER inject_purchase_audit_failure
    BEFORE INSERT ON audit_logs
    WHEN NEW.action = 'PURCHASE_CREATE'
    BEGIN
      SELECT RAISE(ABORT, 'injected audit failure');
    END;
  `);
  const purchaseKey = key('audit-audit-purchase');
  const failed = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    { supplierId: ids.supplierId, item: { partId: ids.partId, quantity: 1, unitPrice: '1.00' } },
    purchaseKey
  );
  assert.equal(failed.statusCode, 500, failed.body);
  const state = env.db.get<{ count: number; status: string }>(
    `SELECT (SELECT COUNT(*) FROM purchase_orders WHERE order_id = ?) AS count, status FROM orders WHERE id = ?`,
    orderId,
    orderId
  );
  assert.deepEqual({ count: state?.count, status: state?.status }, { count: 0, status: 'PENDING_PURCHASE' });

  env.db.exec('DROP TRIGGER inject_purchase_audit_failure;');
  const retry = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/purchase-orders`,
    { supplierId: ids.supplierId, item: { partId: ids.partId, quantity: 1, unitPrice: '1.00' } },
    purchaseKey
  );
  assert.equal(retry.statusCode, 201, retry.body);
  const finalCount = env.db.get<{ count: number }>(
    'SELECT COUNT(*) AS count FROM purchase_orders WHERE order_id = ?',
    orderId
  );
  assert.equal(finalCount?.count, 1);
});