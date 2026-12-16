import { loadConfig } from './config.js';
import { AppDatabase } from './db/database.js';
import { assertSchemaReady, migrate } from './db/migrate.js';
import { buildApp } from './app.js';
import { generateDueSoonNotifications } from './modules/notifications/reminders.js';

/**
 * F（R20）：交期提醒补执行调度。
 * 读取时也会补齐，这里额外在启动后与固定间隔运行，保证长时间不打开通知页也能产生当天提醒；
 * dedupe_key 含业务日与订单，重复执行不会产生重复通知。
 */
function startReminderScheduler(
  db: AppDatabase,
  log: { info: (obj: unknown, msg?: string) => void; error: (obj: unknown, msg?: string) => void }
): NodeJS.Timeout {
  const minutes = Math.max(1, Number(process.env.REMINDER_INTERVAL_MINUTES ?? 10) || 10);
  const run = () => {
    try {
      generateDueSoonNotifications(db);
    } catch (error) {
      log.error({ err: error }, '交期提醒补执行失败');
    }
  };
  run();
  const timer = setInterval(run, minutes * 60_000);
  timer.unref();
  log.info({ intervalMinutes: minutes }, '交期提醒补执行调度已启动');
  return timer;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new AppDatabase(config.databasePath);
  try {
    assertSchemaReady(db);
    // 已有库在升级后可能落后于 migrations：启动时自动补齐，避免新列缺失导致运行期 500。
    const migrated = migrate(db);
    if (migrated.applied.length > 0) {
      console.log(`[迁移] 已自动应用 ${migrated.applied.length} 个迁移：${migrated.applied.join(', ')}`);
    }
  } catch (error) {
    db.close();
    console.error(`[启动失败] ${(error as Error).message}`);
    process.exit(1);
  }

  const app = await buildApp({ db, config });
  const reminderTimer = startReminderScheduler(db, app.log);
  const shutdown = async (signal: string) => {
    app.log.info(`收到 ${signal}，正在停止服务`);
    try {
      clearInterval(reminderTimer);
      await app.close();
      db.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    await app.listen({ port: config.port, host: config.host });
    app.log.info(`厂序已启动：http://${config.host}:${config.port}`);
    app.log.info(`健康检查：http://${config.host}:${config.port}/api/v1/health`);
    app.log.info(`数据库：${config.databasePath}`);
  } catch (error) {
    app.log.error(error);
    db.close();
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      console.error(`端口 ${config.port} 已被占用。请先停止占用进程或修改 .env 中的 PORT。`);
    }
    process.exit(1);
  }
}

void main();
