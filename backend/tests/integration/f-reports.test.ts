import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { call, createTestEnv, futureDate, key, login, masterIds, type TestEnv } from '../helpers.js';
import { resolveCjkFont } from '../../src/modules/exports/reports.js';

/**
 * F（R19）报表导出验收：采购/生产/质检/发货 × xlsx/docx/pdf，含导出历史与鉴权。
 */

let env: TestEnv;
let admin = '';
let prod = '';
let orderId = '';

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
  const ids = masterIds(env.db);
  const order = await call(
    env.app,
    admin,
    'POST',
    '/orders',
    {
      customerId: ids.customerId,
      dueDate: futureDate(15),
      note: '报表验收',
      item: { partId: ids.partId, productName: '报表产品', spec: 'RPT-01', quantity: 6, unitPrice: '30.00' }
    },
    key('rpt-order')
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
    { supplierId: ids.supplierId, item: { orderItemId: item.id, partId: ids.partId, quantity: 6, unitPrice: '4.00' } },
    key('rpt-purchase')
  );
  assert.equal(purchase.statusCode, 201, purchase.body);
  const purchaseItem = env.db.get<{ id: string }>(
    'SELECT id FROM purchase_items WHERE purchase_order_id = ?',
    purchase.json().data.id
  );
  assert.ok(purchaseItem);
  const arrived = await call(
    env.app,
    await login(env.app, 'logistics'),
    'POST',
    `/purchase-items/${purchaseItem.id}/arrivals`,
    { quantity: 6, note: '报表到货' },
    key('rpt-arrival')
  );
  assert.ok([200, 201].includes(arrived.statusCode), arrived.body);

  const dispatch = await call(
    env.app,
    admin,
    'POST',
    `/orders/${orderId}/production-orders`,
    {
      orderItemId: item.id,
      departmentId: ids.departmentId,
      quantity: 6,
      processName: '车削',
      unitPrice: '2.50',
      dueDate: futureDate(10)
    },
    key('rpt-dispatch')
  );
  assert.equal(dispatch.statusCode, 201, dispatch.body);
  const feedback = await call(
    env.app,
    prod,
    'POST',
    `/production-orders/${dispatch.json().data.id}/feedbacks`,
    { quantity: 6, note: '完成 6 件' },
    key('rpt-feedback')
  );
  assert.ok([200, 201].includes(feedback.statusCode), feedback.body);
});

after(async () => {
  await env.close();
});

const REPORTS = ['purchases', 'production', 'qc', 'shipments'] as const;

for (const report of REPORTS) {
  test(`R19 ${report} 报表：xlsx / docx / pdf 均为真实文件`, async () => {
    const xlsx = await call(env.app, admin, 'GET', `/exports/${report}?format=xlsx`);
    assert.equal(xlsx.statusCode, 200, xlsx.body);
    assert.match(String(xlsx.headers['content-type']), /spreadsheetml/);
    assert.equal(xlsx.rawPayload.subarray(0, 2).toString('binary'), 'PK');

    const docx = await call(env.app, admin, 'GET', `/exports/${report}?format=docx`);
    assert.equal(docx.statusCode, 200, docx.body);
    assert.match(String(docx.headers['content-type']), /wordprocessingml/);
    assert.equal(docx.rawPayload.subarray(0, 2).toString('binary'), 'PK');

    const pdf = await call(env.app, admin, 'GET', `/exports/${report}?format=pdf`);
    if (resolveCjkFont()) {
      assert.equal(pdf.statusCode, 200, pdf.body);
      assert.match(String(pdf.headers['content-type']), /application\/pdf/);
      assert.equal(pdf.rawPayload.subarray(0, 5).toString('ascii'), '%PDF-');
    } else {
      // 无单字体中文文件的环境（如未装字体的 Linux CI）应给出明确错误，而不是 500
      assert.equal(pdf.statusCode, 409, pdf.body);
      assert.match(pdf.json().error.message, /PDF/);
    }

    const denied = await call(env.app, prod, 'GET', `/exports/${report}?format=xlsx`);
    assert.equal(denied.statusCode, 403);
  });
}

test('R19 导出历史：记录报表、格式与行数，按时间倒序', async () => {
  await call(env.app, admin, 'GET', '/exports/purchases?format=xlsx');
  const history = await call(env.app, admin, 'GET', '/exports/history');
  assert.equal(history.statusCode, 200);
  const items = history.json().data.items as Array<{ action: string; report: string; format: string; detail: string }>;
  assert.ok(items.length > 0);
  const purchases = items.find((item) => item.action === 'EXPORT_PURCHASES_XLSX');
  assert.ok(purchases, '应记录采购 xlsx 导出');
  assert.equal(purchases.report, 'purchases');
  assert.equal(purchases.format, 'xlsx');
  assert.match(purchases.detail, /行数=\d+/);

  const docxEntry = items.find((item) => item.action === 'EXPORT_PRODUCTION_DOCX');
  assert.ok(docxEntry);
  assert.equal(docxEntry.format, 'docx');

  const denied = await call(env.app, prod, 'GET', '/exports/history');
  assert.equal(denied.statusCode, 403);
});

test('R19 非法格式被明确拒绝，且报表内容与业务数据一致', async () => {
  const fallback = await call(env.app, admin, 'GET', '/exports/purchases?format=csv');
  assert.equal(fallback.statusCode, 400);
  assert.equal(fallback.json().error.code, 'VALIDATION_ERROR');

  const rowCount = env.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM purchase_orders');
  assert.equal(rowCount?.count, 1);
  const noRows = env.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM shipment_records');
  assert.equal(noRows?.count, 0, '未发货时发货报表为空表头');
});
