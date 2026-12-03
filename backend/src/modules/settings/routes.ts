import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { writeAudit } from '../../common/audit.js';
import { createAuthenticate, requireAdmin } from '../../common/auth.js';
import { newId } from '../../common/crypto.js';
import { errors } from '../../common/errors.js';
import { ok } from '../../common/http.js';
import { requireIdempotencyKey, runIdempotent } from '../../common/idempotency.js';
import { nowIso } from '../../common/time.js';
import { validate } from '../../common/validation.js';
import type { AppContext } from '../../common/types.js';
import { MIGRATIONS_DIR } from '../../db/migrate.js';

/** app_settings 中归档目录的设置键。 */
export const ARCHIVE_DIR_SETTING_KEY = 'archive_dir';
const WRITE_PROBE_PREFIX = '.factoryflow-write-probe-';
const MAX_ARCHIVE_FILES = 100;

export type ArchiveDirSource = 'setting' | 'env';

export interface StorageFileInfo {
  name: string;
  size: number;
  updatedAt: string;
}

export interface StorageInfo {
  databasePath: string;
  uploadDir: string;
  archiveDir: string;
  backupDir: string;
  publicDir: string;
  migrationsDir: string;
  archiveDirSource: ArchiveDirSource;
  archiveDirWritable: boolean;
  archiveFiles: StorageFileInfo[];
}

function readSetting(ctx: AppContext, key: string): string | null {
  const row = ctx.db.get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key);
  const value = row?.value.trim();
  return value ? value : null;
}

/**
 * 路径解析规则：绝对路径原样使用；相对路径相对 config.projectRoot。
 * 落库使用解析后的绝对路径，重启/换工作目录后仍指向同一位置。
 */
export function resolveStoragePath(projectRoot: string, value: string): string {
  const trimmed = value.trim();
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(projectRoot, trimmed);
}

function currentArchiveDir(ctx: AppContext): { dir: string; source: ArchiveDirSource } {
  const stored = readSetting(ctx, ARCHIVE_DIR_SETTING_KEY);
  if (stored) {
    return { dir: resolveStoragePath(ctx.config.projectRoot, stored), source: 'setting' };
  }
  return { dir: ctx.config.archiveDir, source: 'env' };
}

/** 当前生效的归档目录：优先 app_settings，其次启动配置（env/默认值）。 */
export function getArchiveDir(ctx: AppContext): string {
  return currentArchiveDir(ctx).dir;
}

/** child 是否等于 parent 或位于 parent 之内（用于禁止归档目录落在静态资源目录中）。 */
function isPathInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}

function probeWritable(dir: string): boolean {
  const probePath = join(dir, `${WRITE_PROBE_PREFIX}${newId()}.tmp`);
  try {
    writeFileSync(probePath, 'ok', { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch {
    return false;
  } finally {
    try {
      rmSync(probePath, { force: true });
    } catch {
      // 清理失败不影响可写性判断结果。
    }
  }
}

function isWritableDirectory(dir: string): boolean {
  try {
    if (!statSync(dir).isDirectory()) return false;
  } catch {
    return false;
  }
  return probeWritable(dir);
}

/** mkdirSync 递归创建后，再通过写临时文件并删除验证真实可写；失败转成 400 校验错误。 */
function ensureWritableDirectory(dir: string): void {
  try {
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? 'UNKNOWN';
    throw errors.validation('归档目录无法创建，请检查路径与权限', [
      { path: 'archiveDir', message: `目录创建失败（${code}）` }
    ]);
  }
  if (!isWritableDirectory(dir)) {
    throw errors.validation('归档目录不可写，请更换目录', [
      { path: 'archiveDir', message: '服务进程无法在目标目录创建临时文件，请检查目录权限' }
    ]);
  }
}

function listArchiveFiles(dir: string): StorageFileInfo[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: Array<StorageFileInfo & { mtimeMs: number }> = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    try {
      const stats = statSync(join(dir, entry.name));
      if (!stats.isFile()) continue;
      files.push({
        name: entry.name,
        size: stats.size,
        updatedAt: new Date(stats.mtimeMs).toISOString(),
        mtimeMs: stats.mtimeMs
      });
    } catch {
      // 目录内容可能在枚举与 stat 之间变化，跳过失效条目。
    }
  }
  files.sort((left, right) => right.mtimeMs - left.mtimeMs || left.name.localeCompare(right.name));
  return files.slice(0, MAX_ARCHIVE_FILES).map((file) => ({
    name: file.name,
    size: file.size,
    updatedAt: file.updatedAt
  }));
}

function buildStorageInfo(ctx: AppContext): StorageInfo {
  const { dir, source } = currentArchiveDir(ctx);
  return {
    databasePath: ctx.config.databasePath,
    uploadDir: ctx.config.uploadDir,
    archiveDir: dir,
    backupDir: ctx.config.backupDir,
    publicDir: ctx.config.publicDir,
    migrationsDir: MIGRATIONS_DIR,
    archiveDirSource: source,
    archiveDirWritable: isWritableDirectory(dir),
    archiveFiles: listArchiveFiles(dir)
  };
}

const storagePathSchema = z.object({
  archiveDir: z
    .string({ error: 'archiveDir 必须是字符串' })
    .trim()
    .min(1, '归档目录不能为空')
    .max(500, '归档目录不能超过 500 个字符')
});

/**
 * 数据存储路径可视化与归档目录切换。仅管理员可用：
 * - GET 返回全部存储路径、当前归档目录来源/可写性/文件清单；
 * - PATCH 持久化新的归档目录（Idempotency-Key + 审计），归档模块通过 getArchiveDir 读取。
 */
export async function registerSettingsRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const admin = { preHandler: [authenticate, requireAdmin] };
  const publicDir = resolve(config.publicDir);

  app.get('/settings/storage', admin, async (request, reply) => {
    return ok(reply, request, buildStorageInfo(ctx));
  });

  app.patch('/settings/storage', admin, async (request, reply) => {
    const key = requireIdempotencyKey(request);
    const input = validate(storagePathSchema, request.body ?? {});
    const actor = request.auth!.user;
    const targetDir = resolveStoragePath(config.projectRoot, input.archiveDir);

    const result = runIdempotent(
      db,
      {
        actorId: actor.id,
        operation: 'settings.storage.update',
        key,
        payload: { archiveDir: targetDir }
      },
      () => {
        const before = currentArchiveDir(ctx);
        if (isPathInside(publicDir, targetDir)) {
          throw errors.validation('归档目录不能设置在静态资源目录（publicDir）内部', [
            { path: 'archiveDir', message: '请选择 publicDir 之外的目录，避免归档文件被静态服务公开' }
          ]);
        }
        ensureWritableDirectory(targetDir);
        db.run(
          `INSERT INTO app_settings(key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          ARCHIVE_DIR_SETTING_KEY,
          targetDir,
          nowIso()
        );
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: 'SETTINGS_STORAGE_UPDATE',
          resourceType: 'SETTINGS',
          result: 'SUCCESS',
          before: { archiveDir: before.dir, archiveDirSource: before.source },
          after: { archiveDir: targetDir, archiveDirSource: 'setting' }
        });
        return { data: buildStorageInfo(ctx) };
      }
    );

    reply.header('Idempotent-Replayed', String(result.replayed));
    return ok(reply, request, result.data, result.replayed ? 200 : result.status);
  });
}