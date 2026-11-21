#!/usr/bin/env node
/**
 * E2E 专用服务：使用独立临时数据库，绝不写入 data/factory.db。
 * 由 playwright.config.ts 的 webServer 启动，端口 8788。
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runtime = join(root, 'test-results', 'e2e-runtime');
const port = process.env.E2E_PORT ?? '8788';

rmSync(runtime, { recursive: true, force: true });
mkdirSync(runtime, { recursive: true });

const env = {
  ...process.env,
  NODE_ENV: 'development',
  PORT: port,
  HOST: '127.0.0.1',
  APP_ORIGIN: `http://127.0.0.1:${port}`,
  DATABASE_PATH: join(runtime, 'factory.db'),
  UPLOAD_DIR: join(runtime, 'uploads'),
  PUBLIC_DIR: join(root, 'frontend', 'dist'),
  BACKUP_DIR: join(runtime, 'backups'),
  ARCHIVE_DIR: join(runtime, 'archives'),
  AUTH_PEPPER: 'e2e-only-pepper-0123456789abcdef0123456789abcdef',
  DEMO_MODE: 'true',
  DEMO_PASSWORD: 'Demo@2026',
  LOG_LEVEL: 'warn',
  SEED_ALLOW: 'yes'
};

function run(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`[e2e-server] ${script} 执行失败，退出码 ${result.status}`);
    process.exit(result.status ?? 1);
  }
}

console.log('[e2e-server] 准备独立数据库：', env.DATABASE_PATH);
run(join(root, 'backend', 'dist', 'db', 'migrate.js'));
run(join(root, 'backend', 'dist', 'db', 'seed.js'), ['--yes']);

console.log(`[e2e-server] 启动 http://127.0.0.1:${port}`);
const server = spawn(process.execPath, [join(root, 'backend', 'dist', 'server.js')], {
  cwd: root,
  env,
  stdio: 'inherit'
});

const shutdown = (signal) => {
  server.kill(signal);
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
server.on('exit', (code) => {
  rmSync(runtime, { recursive: true, force: true });
  process.exit(code ?? 0);
});