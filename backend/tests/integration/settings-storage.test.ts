import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { buildApp } from '../../src/app.js';
import { call, createTestEnv, futureDate, key, login, masterIds, type SeedIds, type TestEnv } from '../helpers.js';

interface StorageFileInfo {
  name: string;
  size: number;
  updatedAt: string;
}

interface StorageData {
  databasePath: string;
  uploadDir: string;
  archiveDir: string;
  backupDir: string;
  publicDir: string;
  migrationsDir: string;
  archiveDirSource: 'setting' | 'env';
  archiveDirWritable: boolean;
  archiveFiles: StorageFileInfo[];
}

let env: TestEnv;
let admin = '';
let prod = '';
let ids: SeedIds;
let switchedDir = '';
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function storageOf(response: { json: () => unknown }): StorageData {
  return (response.json() as { data: StorageData }).data;
}

before(async () => {
  env = await createTestEnv();
  ids = masterIds(env.db);
  admin = await login(env.app, 'admin');
  prod = await login(env.app, 'prod');
});

after(async () => {
  for (const dir of tempDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // 清理临时目录失败不影响断言结果。
    }
  }
  await env.close();
});

test('管理员可看到全部数据存储路径，其他角色 403', async () => {
  const response = await call(env.app, admin, 'GET', '/settings/storage');
  assert.equal(response.statusCode, 200, response.body);
  const data = storageOf(response);
  assert.equal(data.databasePath, env.config.databasePath);
  assert.equal(data.uploadDir, env.config.uploadDir);
  assert.equal(data.archiveDir, env.config.archiveDir);
  assert.equal(data.backupDir, env.config.backupDir);
  assert.equal(data.publicDir, env.config.publicDir);
  assert.match(data.migrationsDir, /migrations$/);
  assert.equal(data.archiveDirSource, 'env');
  assert.equal(typeof data.archiveDirWritable, 'boolean');
  // 初始归档目录尚未创建，GET 不应顺手创建它，只如实报告不可写。
  assert.equal(data.archiveDirWritable, false);
  assert.deepEqual(data.archiveFiles, []);

  const denied = await call(env.app, prod, 'GET', '/settings/storage');
  assert.equal(denied.statusCode, 403, denied.body);
  const anonymous = await call(env.app, null, 'GET', '/settings/storage');
  assert.equal(anonymous.statusCode, 401, anonymous.body);
});

test('PATCH 校验：空串/超长/不可写/publicDir 内/缺幂等键均 400 且不落库', async () => {
  for (const archiveDir of ['', '   ', 'x'.repeat(501)]) {
    const response = await call(env.app, admin, 'PATCH', '/settings/storage', { archiveDir }, key('settings-invalid'));
    assert.equal(response.statusCode, 400, response.body);
    assert.equal(response.json().error.code, 'VALIDATION_ERROR', response.body);
  }

  const missingKey = await call(env.app, admin, 'PATCH', '/settings/storage', {
    archiveDir: join(makeTempDir('factory-settings-nokey-'), 'archives')
  });
  assert.equal(missingKey.statusCode, 400, missingKey.body);

  // 父路径是文件时无法创建目录，模拟真实不可写/不可用路径。
  const blockerFile = join(makeTempDir('factory-settings-blocker-'), 'not-a-directory');
  writeFileSync(blockerFile, 'x');
  const blocked = await call(
    env.app,
    admin,
    'PATCH',
    '/settings/storage',
    { archiveDir: join(blockerFile, 'archives') },
    key('settings-blocked')
  );
  assert.equal(blocked.statusCode, 400, blocked.body);
  assert.equal(blocked.json().error.code, 'VALIDATION_ERROR', blocked.body);

  const insidePublic = await call(
    env.app,
    admin,
    'PATCH',
    '/settings/storage',
    { archiveDir: join(env.config.publicDir, 'archives') },
    key('settings-public')
  );
  assert.equal(insidePublic.statusCode, 400, insidePublic.body);

  const stored = env.db.get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'archive_dir'");
  assert.equal(stored, undefined, '校验失败时不能写入设置');
});

test('相对路径按 config.projectRoot 解析并保存为绝对路径', async () => {
  const relativeName = `.settings-storage-test-${crypto.randomUUID()}`;
  const expected = resolve(env.config.projectRoot, relativeName);
  tempDirs.push(expected);

  const response = await call(
    env.app,
    admin,
    'PATCH',
    '/settings/storage',
    { archiveDir: `  ${relativeName}  ` },
    key('settings-relative')
  );
  assert.equal(response.statusCode, 200, response.body);
  const data = storageOf(response);
  assert.equal(data.archiveDir, expected);
  assert.equal(data.archiveDirSource, 'setting');
  assert.equal(data.archiveDirWritable, true);
  assert.ok(existsSync(expected), '相对路径目录应被创建');
});

test('切换到临时归档目录后持久化：GET 反映、审计留痕、重启后仍生效', async () => {
  const root = makeTempDir('factory-archive-switch-');
  switchedDir = join(root, 'nested', 'archives');
  const idemKey = key('settings-switch');

  const response = await call(env.app, admin, 'PATCH', '/settings/storage', { archiveDir: switchedDir }, idemKey);
  assert.equal(response.statusCode, 200, response.body);
  const data = storageOf(response);
  assert.equal(data.archiveDir, switchedDir);
  assert.equal(data.archiveDirSource, 'setting');
  assert.equal(data.archiveDirWritable, true);
  assert.deepEqual(data.archiveFiles, []);
  assert.ok(existsSync(switchedDir), 'PATCH 应按需递归创建归档目录');

  const stored = env.db.get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'archive_dir'");
  assert.equal(stored?.value, switchedDir);

  const current = await call(env.app, admin, 'GET', '/settings/storage');
  const currentData = storageOf(current);
  assert.equal(currentData.archiveDir, switchedDir);
  assert.equal(currentData.archiveDirSource, 'setting');

  const countAudits = () =>
    env.db.get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'SETTINGS_STORAGE_UPDATE'"
    )?.count ?? 0;
  const auditCountBefore = countAudits();

  // 同键同内容重放：返回首次结果，不重复写审计。
  const replay = await call(env.app, admin, 'PATCH', '/settings/storage', { archiveDir: switchedDir }, idemKey);
  assert.equal(replay.statusCode, 200, replay.body);
  assert.equal(replay.headers['idempotent-replayed'], 'true');
  assert.equal(countAudits(), auditCountBefore);

  const audit = env.db.get<{ before_json: string | null; after_json: string | null }>(
    `SELECT before_json, after_json FROM audit_logs
     WHERE action = 'SETTINGS_STORAGE_UPDATE' ORDER BY created_at DESC LIMIT 1`
  );
  assert.ok(audit);
  assert.match(audit.before_json ?? '', /archiveDir/);
  assert.match(audit.after_json ?? '', /archiveDir/);
  assert.match(audit.after_json ?? '', /setting/);

  // 模拟重启：同一数据库上重建 Fastify 实例，设置仍然生效。
  const restarted = await buildApp({ db: env.db, config: env.config, serveStatic: false });
  try {
    const restartedResponse = await call(restarted, admin, 'GET', '/settings/storage');
    assert.equal(restartedResponse.statusCode, 200, restartedResponse.body);
    const restartedData = storageOf(restartedResponse);
    assert.equal(restartedData.archiveDir, switchedDir);
    assert.equal(restartedData.archiveDirSource, 'setting');
  } finally {
    await restarted.close();
  }
});

test('归档目录文件列表：只列文件、按更新时间倒序、最多 100 条', async () => {
  mkdirSync(join(switchedDir, 'subdir'), { recursive: true });
  writeFileSync(join(switchedDir, 'older.csv'), 'a');
  writeFileSync(join(switchedDir, 'newer.xlsx'), 'bb');
  writeFileSync(join(switchedDir, 'subdir', 'ignored.txt'), 'c');
  const base = Date.now() - 10 * 60_000;
  utimesSync(join(switchedDir, 'older.csv'), new Date(base), new Date(base));
  utimesSync(join(switchedDir, 'newer.xlsx'), new Date(base + 60_000), new Date(base + 60_000));

  const listed = await call(env.app, admin, 'GET', '/settings/storage');
  const files = storageOf(listed).archiveFiles;
  assert.equal(files.some((file) => file.name === 'subdir'), false, '目录不应出现在文件列表');
  assert.deepEqual(files.slice(0, 2).map((file) => file.name), ['newer.xlsx', 'older.csv']);
  assert.equal(files[0]?.size, 2);
  assert.ok(files.every((file) => Number.isFinite(file.size) && !Number.isNaN(Date.parse(file.updatedAt))));

  for (let index = 0; index < 105; index += 1) {
    writeFileSync(join(switchedDir, `bulk-${String(index).padStart(3, '0')}.dat`), 'x');
  }
  const capped = await call(env.app, admin, 'GET', '/settings/storage');
  assert.equal(storageOf(capped).archiveFiles.length, 100);
});

test('归档月报写入页面切换后的目录，并提供可读的 xlsx/csv 路径', async () => {
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const orderId = crypto.randomUUID();
  const itemId = crypto.randomUUID();
  const completedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  env.db.run(
    `INSERT INTO orders(id, order_no, customer_id, customer_name, due_date, status, note, created_by, created_at, updated_at)
     VALUES (?, ?, ?, '归档设置客户（合成）', ?, 'COMPLETED', '', (SELECT id FROM users WHERE username = 'admin'), ?, ?)`,
    orderId,
    'SO-SETTINGS-ARCHIVE-001',
    ids.customerId,
    futureDate(1),
    completedAt,
    completedAt
  );
  env.db.run(
    `INSERT INTO order_items(id, order_id, part_id, product_name, spec, quantity, unit_price_cents, created_at)
     VALUES (?, ?, NULL, '归档设置产品', 'ST-1', 3, 1500, ?)`,
    itemId,
    orderId,
    completedAt
  );

  const preview = await call(env.app, admin, 'GET', `/orders/archive-preview?month=${month}`);
  assert.equal(preview.statusCode, 200, preview.body);
  assert.equal(preview.json().data.month, month);
  assert.ok(preview.json().data.rows.some((row: { id: string }) => row.id === orderId));
  // 预览返回的月报路径也必须来自切换后的归档目录。
  assert.equal(preview.json().data.archiveDir, switchedDir);
  assert.equal(preview.json().data.xlsxPath, join(switchedDir, `${month}-已完成订单.xlsx`));
  assert.equal(preview.json().data.csvPath, join(switchedDir, `${month}-已完成订单.csv`));

  const archived = await call(env.app, admin, 'POST', '/orders/archive-month', { month }, key('archive-switched'));
  assert.equal(archived.statusCode, 200, archived.body);
  assert.equal(archived.json().data.archived, 1, archived.body);
  const xlsxPath = archived.json().data.xlsxPath as string;
  const csvPath = archived.json().data.csvPath as string;
  assert.ok(xlsxPath.startsWith(switchedDir), `xlsxPath=${xlsxPath} 应位于 ${switchedDir}`);
  assert.ok(csvPath.startsWith(switchedDir), `csvPath=${csvPath} 应位于 ${switchedDir}`);
  assert.equal(basename(xlsxPath), `${month}-已完成订单.xlsx`);
  assert.ok(existsSync(xlsxPath), 'xlsx 应写入切换后的归档目录');
  assert.ok(existsSync(csvPath), 'csv 应写入切换后的归档目录');
  assert.match(readFileSync(csvPath, 'utf8'), /SO-SETTINGS-ARCHIVE-001/);

  const storage = await call(env.app, admin, 'GET', '/settings/storage');
  const names = storageOf(storage).archiveFiles.map((file) => file.name);
  assert.ok(names.includes(basename(xlsxPath)));
  assert.ok(names.includes(basename(csvPath)));

  // 非管理员依旧不能触发归档。
  const denied = await call(env.app, prod, 'POST', '/orders/archive-month', { month });
  assert.equal(denied.statusCode, 403, denied.body);
});