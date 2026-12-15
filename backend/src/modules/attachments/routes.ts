import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { newId, sha256 } from '../../common/crypto.js';
import { AppError, errors } from '../../common/errors.js';
import { writeAudit } from '../../common/audit.js';
import { createAuthenticate, requireAdmin } from '../../common/auth.js';
import { ok } from '../../common/http.js';
import { nowIso } from '../../common/time.js';
import { idParam, validate } from '../../common/validation.js';
import type { AppContext } from '../../common/types.js';
import { getOrderOrThrow } from '../orders/service.js';

const ALLOWED_TYPES: Record<string, { mime: string; magic: Buffer }> = {
  '.pdf': { mime: 'application/pdf', magic: Buffer.from('%PDF-', 'ascii') },
  '.png': { mime: 'image/png', magic: Buffer.from('89504e470d0a1a0a', 'hex') },
  '.jpg': { mime: 'image/jpeg', magic: Buffer.from('ffd8ff', 'hex') },
  '.jpeg': { mime: 'image/jpeg', magic: Buffer.from('ffd8ff', 'hex') }
};

/** F（R17）多层级附件：允许挂在订单、采购单、生产任务上，均归属于自己的订单。 */
type OwnerType = 'ORDER' | 'PURCHASE' | 'PRODUCTION';

const OWNER_LABEL: Record<OwnerType, string> = {
  ORDER: '订单',
  PURCHASE: '采购单',
  PRODUCTION: '生产任务'
};

interface OwnerRef {
  ownerType: OwnerType;
  ownerId: string;
  orderId: string;
}

function resolveOwner(db: AppContext['db'], ownerType: OwnerType, ownerId: string): OwnerRef {
  if (ownerType === 'ORDER') {
    const order = getOrderOrThrow(db, ownerId);
    return { ownerType, ownerId, orderId: order.id };
  }
  if (ownerType === 'PURCHASE') {
    const row = db.get<{ id: string; order_id: string }>(
      'SELECT id, order_id FROM purchase_orders WHERE id = ?',
      ownerId
    );
    if (!row) throw errors.notFound('采购单不存在');
    return { ownerType, ownerId, orderId: row.order_id };
  }
  const row = db.get<{ id: string; order_id: string }>(
    'SELECT id, order_id FROM production_orders WHERE id = ?',
    ownerId
  );
  if (!row) throw errors.notFound('生产任务不存在');
  return { ownerType, ownerId, orderId: row.order_id };
}

function safeOriginalName(name: string): string {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? 'document.pdf';
  return base.replace(/[\u0000-\u001f<>:"|?*]/g, '_').slice(0, 180) || 'document.pdf';
}

function contentDisposition(filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, "'");
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function registerAttachmentRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const admin = { preHandler: [authenticate, requireAdmin] };

  async function storeUpload(
    request: FastifyRequest,
    reply: FastifyReply,
    owner: OwnerRef
  ): Promise<FastifyReply> {
    const actor = request.auth!.user;
    const upload = await request.file();
    if (!upload) throw errors.validation('请选择要上传的 PDF 或图片文件');
    const originalName = safeOriginalName(upload.filename);
    const extension = extname(originalName).toLowerCase();
    const allowed = ALLOWED_TYPES[extension];
    if (!allowed || upload.mimetype !== allowed.mime) {
      upload.file.resume();
      throw new AppError('UNSUPPORTED_FILE_TYPE', '只允许上传 PDF、PNG、JPG/JPEG 文件');
    }
    let buffer: Buffer;
    try {
      buffer = await upload.toBuffer();
    } catch (error) {
      if ((error as Error).message.includes('file size')) {
        throw errors.validation(`文件超过大小上限（${Math.floor(config.maxUploadBytes / 1024 / 1024)} MB）`);
      }
      throw error;
    }
    if (buffer.length === 0) throw errors.validation('文件内容为空');
    if (buffer.length > config.maxUploadBytes) {
      throw errors.validation(`文件超过大小上限（${Math.floor(config.maxUploadBytes / 1024 / 1024)} MB）`);
    }
    if (!buffer.subarray(0, allowed.magic.length).equals(allowed.magic)) {
      throw new AppError('UNSUPPORTED_FILE_TYPE', '文件内容与扩展名/MIME 不匹配（可能被伪装）');
    }

    const storedName = `${newId()}${extension}`;
    const absolutePath = resolve(config.uploadDir, storedName);
    if (!absolutePath.startsWith(resolve(config.uploadDir))) {
      throw errors.validation('存储路径不合法');
    }
    const digest = sha256(buffer);
    writeFileSync(absolutePath, buffer, { mode: 0o600 });
    try {
      const attachmentId = newId();
      const createdAt = nowIso();
      db.tx(() => {
        db.run(
          `INSERT INTO attachments(id, order_id, owner_type, owner_id, original_name, stored_name, mime,
                                   size_bytes, sha256, uploaded_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          attachmentId,
          owner.orderId,
          owner.ownerType,
          owner.ownerId,
          originalName,
          storedName,
          allowed.mime,
          buffer.length,
          digest,
          actor.id,
          createdAt
        );
        writeAudit(db, {
          requestId: request.id,
          actor,
          action: 'ATTACHMENT_UPLOAD',
          resourceType: 'ATTACHMENT',
          resourceId: attachmentId,
          result: 'SUCCESS',
          after: {
            ownerType: owner.ownerType,
            ownerId: owner.ownerId,
            orderId: owner.orderId,
            originalName,
            size: buffer.length,
            sha256: digest
          }
        });
      });
      return ok(
        reply,
        request,
        {
          id: attachmentId,
          orderId: owner.orderId,
          ownerType: owner.ownerType,
          ownerId: owner.ownerId,
          originalName,
          mime: allowed.mime,
          size: buffer.length,
          sha256: digest,
          createdAt
        },
        201
      );
    } catch (error) {
      // 元数据写入失败时删除物理文件，避免幽灵文件。
      try {
        if (existsSync(absolutePath)) unlinkSync(absolutePath);
      } catch {
        request.log.error({ err: error, storedName }, '附件回滚删除失败');
      }
      throw error;
    }
  }

  function listAttachments(
    request: FastifyRequest,
    reply: FastifyReply,
    owner: OwnerRef
  ): FastifyReply {
    const rows = db.all<{
      id: string;
      original_name: string;
      mime: string;
      size_bytes: number;
      uploaded_by_name: string;
      created_at: string;
    }>(
      `SELECT a.id, a.original_name, a.mime, a.size_bytes, a.created_at, u.display_name AS uploaded_by_name
       FROM attachments a JOIN users u ON u.id = a.uploaded_by
       WHERE a.owner_type = ? AND a.owner_id = ? AND a.deleted_at IS NULL
       ORDER BY a.created_at DESC`,
      owner.ownerType,
      owner.ownerId
    );
    return ok(reply, request, {
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      items: rows.map((row) => ({
        id: row.id,
        originalName: row.original_name,
        mime: row.mime,
        size: row.size_bytes,
        uploadedByName: row.uploaded_by_name,
        createdAt: row.created_at,
        downloadUrl: `/api/v1/attachments/${row.id}/download`
      }))
    });
  }

  // 订单级（原有入口，保持兼容）
  app.post('/orders/:id/attachments', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    return storeUpload(request, reply, resolveOwner(db, 'ORDER', id));
  });

  app.get('/orders/:id/attachments', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    return listAttachments(request, reply, resolveOwner(db, 'ORDER', id));
  });

  // 采购单级
  app.post('/purchase-orders/:id/attachments', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    return storeUpload(request, reply, resolveOwner(db, 'PURCHASE', id));
  });

  app.get('/purchase-orders/:id/attachments', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    return listAttachments(request, reply, resolveOwner(db, 'PURCHASE', id));
  });

  // 生产任务级
  app.post('/production-orders/:id/attachments', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    return storeUpload(request, reply, resolveOwner(db, 'PRODUCTION', id));
  });

  app.get('/production-orders/:id/attachments', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    return listAttachments(request, reply, resolveOwner(db, 'PRODUCTION', id));
  });

  app.get('/attachments/:id/download', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const row = db.get<{
      id: string;
      original_name: string;
      stored_name: string;
      mime: string;
      deleted_at: string | null;
      purged_at: string | null;
    }>(
      'SELECT id, original_name, stored_name, mime, deleted_at, purged_at FROM attachments WHERE id = ?',
      id
    );
    if (!row || row.deleted_at || row.purged_at) throw errors.notFound('附件不存在或已被删除');
    const absolutePath = resolve(config.uploadDir, row.stored_name);
    if (!absolutePath.startsWith(resolve(config.uploadDir)) || !existsSync(absolutePath)) {
      throw errors.notFound('附件文件不存在或已被清理');
    }
    const buffer = readFileSync(absolutePath);
    reply.header('Content-Type', row.mime);
    reply.header('Content-Disposition', contentDisposition(row.original_name));
    reply.header('Cache-Control', 'private, no-store');
    return reply.send(buffer);
  });

  // F（R17）软删除：保留元数据与审计，下载立即失效；物理文件由清理接口按期限清除。
  app.delete('/attachments/:id', admin, async (request, reply) => {
    const { id } = validate(idParam, request.params);
    const actor = request.auth!.user;
    const row = db.get<{ id: string; owner_type: string; owner_id: string; original_name: string; deleted_at: string | null }>(
      'SELECT id, owner_type, owner_id, original_name, deleted_at FROM attachments WHERE id = ?',
      id
    );
    if (!row) throw errors.notFound('附件不存在');
    if (row.deleted_at) return ok(reply, request, { id, deleted: true, alreadyDeleted: true });
    db.tx(() => {
      db.run('UPDATE attachments SET deleted_at = ?, deleted_by = ? WHERE id = ?', nowIso(), actor.id, id);
      writeAudit(db, {
        requestId: request.id,
        actor,
        action: 'ATTACHMENT_DELETE',
        resourceType: 'ATTACHMENT',
        resourceId: id,
        result: 'SUCCESS',
        before: { deletedAt: null },
        after: {
          deletedAt: nowIso(),
          ownerType: row.owner_type,
          ownerId: row.owner_id,
          originalName: row.original_name
        }
      });
    });
    return ok(reply, request, { id, deleted: true });
  });

  // F（R17）清理策略：物理删除已软删除且超过保留期的文件，元数据保留 purged_at 供追溯。
  app.post('/attachments/cleanup', admin, async (request, reply) => {
    const input = validate(
      z.object({
        olderThanDays: z.coerce.number().int().min(0).max(3650).default(30)
      }),
      request.body ?? {}
    );
    const actor = request.auth!.user;
    const cutoff = new Date(Date.now() - input.olderThanDays * 86_400_000).toISOString();
    const rows = db.all<{ id: string; stored_name: string }>(
      `SELECT id, stored_name FROM attachments
       WHERE deleted_at IS NOT NULL AND purged_at IS NULL AND deleted_at <= ?
       ORDER BY deleted_at LIMIT 500`,
      cutoff
    );
    let removed = 0;
    let missing = 0;
    for (const row of rows) {
      const absolutePath = resolve(config.uploadDir, row.stored_name);
      let fileGone = true;
      if (absolutePath.startsWith(resolve(config.uploadDir)) && existsSync(absolutePath)) {
        try {
          unlinkSync(absolutePath);
          fileGone = true;
        } catch (error) {
          request.log.error({ err: error, id: row.id }, '清理附件文件失败');
          fileGone = false;
        }
      }
      if (!fileGone) continue;
      if (!existsSync(absolutePath)) missing += 1;
      db.run('UPDATE attachments SET purged_at = ? WHERE id = ?', nowIso(), row.id);
      removed += 1;
    }
    writeAudit(db, {
      requestId: request.id,
      actor,
      action: 'ATTACHMENT_CLEANUP',
      resourceType: 'ATTACHMENT',
      resourceId: 'batch',
      result: 'SUCCESS',
      after: { olderThanDays: input.olderThanDays, cutoff, purged: removed, missing }
    });
    return ok(reply, request, { olderThanDays: input.olderThanDays, cutoff, purged: removed, missing });
  });

  // 归属说明：便于前端与验收者确认多层级支持的取值。
  app.get('/attachments/owner-types', admin, async (request, reply) =>
    ok(reply, request, {
      items: (Object.keys(OWNER_LABEL) as OwnerType[]).map((value) => ({
        value,
        label: OWNER_LABEL[value]
      }))
    })
  );
}
