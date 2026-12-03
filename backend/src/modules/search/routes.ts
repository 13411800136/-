import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createAuthenticate } from '../../common/auth.js';
import { ok } from '../../common/http.js';
import { validate } from '../../common/validation.js';
import type { AppContext } from '../../common/types.js';
import { ORDER_STATUS_LABELS, effectiveStatus, type OrderStatus } from '../orders/service.js';

const searchQuery = z.object({
  q: z.string().trim().min(1, '请输入搜索关键词').max(60, '搜索关键词最多 60 个字符'),
  limit: z.coerce.number().int().min(1).max(10).default(6)
});

function likeParam(keyword: string): string {
  return `%${keyword.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

export async function registerSearchRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const auth = { preHandler: [authenticate] };

  /**
   * 全局搜索：管理员可搜全部订单/客户/配件；现场角色只搜自己职责范围内的订单。
   * 只返回定位与展示所需字段，不返回价格、利润等敏感数据。
   */
  app.get('/search', auth, async (request, reply) => {
    const query = validate(searchQuery, request.query);
    const keyword = query.q;
    const like = likeParam(keyword);
    const actor = request.auth!.user;

    let scopeSql = '';
    const scopeParams: string[] = [];
    if (actor.role === 'PRODUCTION') {
      scopeSql = "AND o.status = 'IN_PRODUCTION' AND EXISTS (SELECT 1 FROM production_orders p WHERE p.order_id = o.id AND p.department_id = ?)";
      scopeParams.push(actor.departmentId ?? '');
    } else if (actor.role === 'LOGISTICS') {
      scopeSql = "AND o.status IN ('PURCHASING', 'SHIPPING')";
    } else if (actor.role === 'QC') {
      scopeSql = "AND o.status = 'PENDING_QC'";
    } else if (actor.role === 'PACKING') {
      scopeSql = "AND o.status = 'PACKING'";
    }
    if (actor.role !== 'ADMIN') {
      scopeSql += ' AND o.archived_at IS NULL';
    }

    const orders = db
      .all<{
        id: string;
        order_no: string;
        customer_name: string;
        status: OrderStatus;
        cancelled_at: string | null;
        archived_at: string | null;
        due_date: string;
        products: string | null;
      }>(
        `SELECT o.id, o.order_no, o.customer_name, o.status, o.cancelled_at, o.archived_at, o.due_date,
                (SELECT group_concat(i.product_name, '、') FROM order_items i WHERE i.order_id = o.id) AS products
         FROM orders o
         WHERE o.deleted_at IS NULL
           AND o.cancelled_at IS NULL
           ${scopeSql}
           AND (
             o.order_no LIKE ? ESCAPE '\\'
             OR o.customer_name LIKE ? ESCAPE '\\'
             OR EXISTS (
               SELECT 1 FROM order_items i
               WHERE i.order_id = o.id AND i.product_name LIKE ? ESCAPE '\\'
             )
           )
         ORDER BY CASE WHEN o.order_no = ? THEN 0 ELSE 1 END, o.created_at DESC
         LIMIT ?`,
        ...scopeParams,
        like,
        like,
        like,
        keyword,
        query.limit
      )
      .map((row) => ({
        id: row.id,
        orderNo: row.order_no,
        customerName: row.customer_name,
        productName: row.products ?? '',
        status: effectiveStatus(row),
        statusLabel: ORDER_STATUS_LABELS[effectiveStatus(row)] ?? effectiveStatus(row),
        dueDate: row.due_date,
        archived: row.archived_at !== null
      }));

    const customers =
      actor.role === 'ADMIN'
        ? db
            .all<{ id: string; code: string; name: string; contact: string | null }>(
              `SELECT id, code, name, contact FROM customers
               WHERE active = 1
                 AND (name LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\' OR contact LIKE ? ESCAPE '\\')
               ORDER BY name LIMIT ?`,
              like,
              like,
              like,
              query.limit
            )
            .map((row) => ({ id: row.id, code: row.code, name: row.name, contact: row.contact ?? '' }))
        : [];

    const parts =
      actor.role === 'ADMIN'
        ? db
            .all<{ id: string; code: string; name: string; spec: string | null }>(
              `SELECT id, code, name, spec FROM parts
               WHERE active = 1
                 AND (name LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\' OR spec LIKE ? ESCAPE '\\')
               ORDER BY name LIMIT ?`,
              like,
              like,
              like,
              query.limit
            )
            .map((row) => ({ id: row.id, code: row.code, name: row.name, spec: row.spec ?? '' }))
        : [];

    return ok(reply, request, {
      query: keyword,
      scope: actor.role,
      orders,
      customers,
      parts,
      total: orders.length + customers.length + parts.length
    });
  });
}