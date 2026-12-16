import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import ExcelJS from 'exceljs';
import { call, createTestEnv, key, login, type TestEnv } from '../helpers.js';

/**
 * F（R18）Excel 导入验收：模板、预览校验、确认导入、事务回滚、幂等与鉴权。
 */

let env: TestEnv;
let admin = '';
let prod = '';

function multipart(filename: string, mime: string, content: Buffer): { payload: Buffer; contentType: string } {
  const boundary = `----import${Date.now()}${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return { payload: Buffer.concat([head, content, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function buildXlsx(headers: string[], rows: string[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Sheet1');
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row);
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

async function preview(entity: string, buffer: Buffer, filename = 'import.xlsx') {
  const form = multipart(filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer);
  return env.app.inject({
    method: 'POST',
    url: `/api/v1/imports/preview/${entity}`,
    headers: { cookie: admin, 'content-type': form.contentType },
    payload: form.payload
  });
}

before(async () => {
  env = await createTestEnv();
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
});

after(async () => {
  await env.close();
});

test('R18 模板下载：三类基础数据均返回真实 xlsx', async () => {
  for (const entity of ['customers', 'suppliers', 'parts']) {
    const response = await call(env.app, admin, 'GET', `/imports/template/${entity}`);
    assert.equal(response.statusCode, 200, response.body);
    assert.match(String(response.headers['content-type']), /spreadsheetml/);
    assert.equal(response.rawPayload.subarray(0, 2).toString('binary'), 'PK');
  }
  const notFound = await call(env.app, admin, 'GET', '/imports/template/unknown');
  assert.equal(notFound.statusCode, 404);
});

test('R18 预览：合法文件通过，表头缺失与行内错误被逐行标注', async () => {
  const good = await buildXlsx(
    ['编码', '名称', '联系人', '税号', '地址'],
    [
      ['IMP-001', '导入客户一', '张三', '91310000', '上海'],
      ['IMP-002', '导入客户二', '', '', '']
    ]
  );
  const previewed = await preview('customers', good);
  assert.equal(previewed.statusCode, 200, previewed.body);
  assert.equal(previewed.json().data.validCount, 2);
  assert.equal(previewed.json().data.invalidCount, 0);

  const badHeader = await buildXlsx(['编号', '名称'], [['X-1', '客户']]);
  const headerError = await preview('customers', badHeader);
  assert.equal(headerError.statusCode, 400, headerError.body);

  const badRows = await buildXlsx(
    ['编码', '名称', '联系人'],
    [
      ['CUS-001', '已存在的客户', ''],
      ['IMP-003', '重复编码', ''],
      ['IMP-003', '文件内重复', ''],
      ['1', '编码太短', '']
    ]
  );
  const rows = await preview('customers', badRows);
  assert.equal(rows.statusCode, 200, rows.body);
  const items = rows.json().data.rows as Array<{ rowNumber: number; errors: string[] }>;
  assert.ok(items.find((row) => row.rowNumber === 2)?.errors.length);
  assert.equal(items.find((row) => row.rowNumber === 3)?.errors.length, 0);
  assert.ok(items.find((row) => row.rowNumber === 4)?.errors.some((message) => message.includes('重复')));
  assert.ok(items.find((row) => row.rowNumber === 5)?.errors.length);

  const textFile = multipart('import.csv', 'text/csv', Buffer.from('a,b', 'utf8'));
  const wrongType = await env.app.inject({
    method: 'POST',
    url: '/api/v1/imports/preview/customers',
    headers: { cookie: admin, 'content-type': textFile.contentType },
    payload: textFile.payload
  });
  assert.equal(wrongType.statusCode, 400);

  const denied = await env.app.inject({
    method: 'POST',
    url: '/api/v1/imports/preview/customers',
    headers: { cookie: prod, 'content-type': 'multipart/form-data; boundary=x' },
    payload: Buffer.from('')
  });
  assert.equal(denied.statusCode, 403);
});

test('R18 确认导入：事务写入、审计留痕、幂等重放', async () => {
  const rows = [
    { values: { code: 'IMP-101', name: '确认导入客户一', contact: '李四', taxNo: '', address: '' } },
    { values: { code: 'IMP-102', name: '确认导入客户二', contact: '', taxNo: '', address: '' } }
  ];
  const importKey = key('import-customers');
  const created = await call(env.app, admin, 'POST', '/imports/customers/confirm', { rows }, importKey);
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().data.created, 2);

  const stored = env.db.all<{ code: string; name: string }>(
    "SELECT code, name FROM customers WHERE code LIKE 'IMP-10%' ORDER BY code"
  );
  assert.deepEqual(
    stored.map((row) => row.code),
    ['IMP-101', 'IMP-102']
  );

  const replayed = await call(env.app, admin, 'POST', '/imports/customers/confirm', { rows }, importKey);
  assert.equal(replayed.statusCode, 200);
  assert.equal(replayed.headers['idempotent-replayed'], 'true');

  // 新键重复导入同一批编码应整体拒绝
  const duplicate = await call(env.app, admin, 'POST', '/imports/customers/confirm', { rows }, key('import-customers-2'));
  assert.equal(duplicate.statusCode, 400, duplicate.body);

  const audit = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'MASTER_IMPORT' AND resource_id = 'customers'"
  );
  assert.equal(audit?.count, 1);
});

test('R18 配件导入：单位缺省为件，非法行整批拒绝且不落库', async () => {
  const okRows = [{ values: { code: 'IMP-PART-1', name: '导入配件', spec: 'M8', unit: '' } }];
  const created = await call(env.app, admin, 'POST', '/imports/parts/confirm', { rows: okRows }, key('import-parts'));
  assert.equal(created.statusCode, 201, created.body);
  const part = env.db.get<{ unit: string }>("SELECT unit FROM parts WHERE code = 'IMP-PART-1'");
  assert.equal(part?.unit, '件');

  const invalid = [
    { values: { code: 'IMP-PART-2', name: '合法配件', spec: '', unit: '' } },
    { values: { code: '1', name: '', spec: '', unit: '' } }
  ];
  const rejected = await call(env.app, admin, 'POST', '/imports/parts/confirm', { rows: invalid }, key('import-parts-bad'));
  assert.equal(rejected.statusCode, 400);
  const count = env.db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM parts WHERE code IN ('IMP-PART-2')"
  );
  assert.equal(count?.count, 0, '整批拒绝时不应写入任何行');
});
