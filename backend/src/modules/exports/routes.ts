import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { writeAudit } from '../../common/audit.js';
import { createAuthenticate, requireAdmin } from '../../common/auth.js';
import { errors } from '../../common/errors.js';
import { ok } from '../../common/http.js';
import { businessDate } from '../../common/time.js';
import { validate } from '../../common/validation.js';
import type { AppContext } from '../../common/types.js';
import { ORDER_STATUS_LABELS, effectiveStatus, type OrderStatus } from '../orders/service.js';
import {
  buildExport,
  EXPORT_CONTENT_TYPES,
  isExportFormat,
  type ExportFormat,
  type ReportSpec
} from './reports.js';

function fmtTime(value: string | null | undefined): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(new Date(value));
}

function fmtMoney(cents: number | null | undefined): string {
  return ((cents ?? 0) / 100).toFixed(2);
}

const exportQuery = z.object({
  status: z
    .enum([
      'PENDING_PURCHASE',
      'PURCHASING',
      'IN_PRODUCTION',
      'PENDING_QC',
      'QC_DONE',
      'PACKING',
      'SHIPPING',
      'COMPLETED',
      'CANCELLED'
    ])
    .optional(),
  keyword: z.string().trim().max(80).optional(),
  archived: z.enum(['0', '1']).optional()
});

interface ExportRow {
  order_no: string;
  customer_name: string;
  product_name: string;
  spec: string;
  quantity: number;
  unit_price_cents: number;
  due_date: string;
  status: OrderStatus;
  cancelled_at: string | null;
  created_at: string;
}

export async function registerExportRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;
  const authenticate = createAuthenticate(db, config);
  const admin = { preHandler: [authenticate, requireAdmin] };

  app.get('/exports/orders.xlsx', admin, async (request, reply) => {
    const query = validate(exportQuery, request.query);
    const where: string[] = ['o.deleted_at IS NULL'];
    where.push(query.archived === '1' ? 'o.archived_at IS NOT NULL' : 'o.archived_at IS NULL');
    const params: string[] = [];
    if (query.status === 'CANCELLED') {
      where.push('o.cancelled_at IS NOT NULL');
    } else if (query.status) {
      where.push('o.cancelled_at IS NULL AND o.status = ?');
      params.push(query.status);
    } else {
      where.push('o.cancelled_at IS NULL');
    }
    if (query.keyword) {
      where.push('(o.order_no LIKE ? OR o.customer_name LIKE ? OR oi.product_name LIKE ? OR oi.spec LIKE ?)');
      const like = `%${query.keyword}%`;
      params.push(like, like, like, like);
    }
    const rows = db.all<ExportRow>(
      `SELECT o.order_no, o.customer_name, oi.product_name, oi.spec, oi.quantity,
              oi.unit_price_cents, o.due_date, o.status, o.cancelled_at, o.created_at
       FROM orders o JOIN order_items oi ON oi.order_id = o.id
       WHERE ${where.join(' AND ')}
       ORDER BY o.created_at DESC, o.id DESC LIMIT 10000`,
      ...params
    );

    const workbook = new ExcelJS.Workbook();
    workbook.creator = '厂序 FactoryFlow';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet('订单列表', {
      views: [{ state: 'frozen', ySplit: 1 }]
    });
    sheet.columns = [
      { header: '订单号', key: 'orderNo', width: 22 },
      { header: '客户', key: 'customer', width: 26 },
      { header: '产品', key: 'product', width: 22 },
      { header: '规格', key: 'spec', width: 24 },
      { header: '数量', key: 'quantity', width: 10 },
      { header: '单价(元)', key: 'unitPrice', width: 14 },
      { header: '金额(元)', key: 'amount', width: 16 },
      { header: '交期', key: 'dueDate', width: 14 },
      { header: '状态', key: 'status', width: 14 },
      { header: '创建时间(北京时间)', key: 'createdAt', width: 22 }
    ];
    const header = sheet.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A34' } };
    header.alignment = { vertical: 'middle' };
    header.height = 24;

    for (const row of rows) {
      const added = sheet.addRow({
        orderNo: row.order_no,
        customer: row.customer_name,
        product: row.product_name,
        spec: row.spec,
        quantity: row.quantity,
        unitPrice: Number((row.unit_price_cents / 100).toFixed(2)),
        amount: Number(((row.quantity * row.unit_price_cents) / 100).toFixed(2)),
        dueDate: row.due_date,
        status: ORDER_STATUS_LABELS[effectiveStatus(row)],
        createdAt: new Intl.DateTimeFormat('zh-CN', {
          timeZone: 'Asia/Shanghai',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        }).format(new Date(row.created_at))
      });
      added.getCell('unitPrice').numFmt = '#,##0.00';
      added.getCell('amount').numFmt = '#,##0.00';
      added.alignment = { vertical: 'middle' };
    }
    sheet.autoFilter = { from: 'A1', to: 'J1' };
    if (rows.length === 0) {
      sheet.addRow({
        orderNo: '（当前筛选条件下没有订单）',
        customer: '',
        product: '',
        spec: '',
        quantity: '',
        unitPrice: '',
        amount: '',
        dueDate: '',
        status: '',
        createdAt: ''
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `订单列表-${businessDate()}.xlsx`;
    writeAudit(db, {
      requestId: request.id,
      actor: request.auth!.user,
      action: 'EXPORT_ORDERS_XLSX',
      resourceType: 'EXPORT',
      resourceId: 'orders.xlsx',
      result: 'SUCCESS',
      detail: `行数=${rows.length}，条件=${JSON.stringify(query)}`
    });
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('Content-Disposition', `attachment; filename="orders-${businessDate()}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    reply.header('Cache-Control', 'private, no-store');
    return reply.send(Buffer.from(buffer));
  });

  app.get('/exports/inventory.xlsx', admin, async (request, reply) => {
    const parts = db.all<{ name: string; spec: string; unit: string; quantity: number; active: number }>(
      `SELECT p.name, p.spec, p.unit, COALESCE(i.quantity, 0) AS quantity, p.active
       FROM parts p LEFT JOIN part_inventory i ON i.part_id = p.id
       ORDER BY p.active DESC, p.name`
    );
    const products = db.all<{ name: string; spec: string; quantity: number }>(
      `SELECT product_name AS name, spec, quantity FROM product_inventory ORDER BY product_name, spec`
    );
    const workbook = new ExcelJS.Workbook();
    workbook.creator = '厂序 FactoryFlow';
    workbook.created = new Date();
    const partSheet = workbook.addWorksheet('配件库存', { views: [{ state: 'frozen', ySplit: 1 }] });
    partSheet.columns = [
      { header: '配件名称', key: 'name', width: 26 },
      { header: '规格', key: 'spec', width: 24 },
      { header: '单位', key: 'unit', width: 10 },
      { header: '库存数量', key: 'quantity', width: 14 },
      { header: '状态', key: 'status', width: 10 }
    ];
    for (const row of parts) {
      partSheet.addRow({ name: row.name, spec: row.spec, unit: row.unit, quantity: row.quantity, status: row.active === 1 ? '启用' : '停用' });
    }
    const productSheet = workbook.addWorksheet('成品库存', { views: [{ state: 'frozen', ySplit: 1 }] });
    productSheet.columns = [
      { header: '成品名称', key: 'name', width: 26 },
      { header: '规格', key: 'spec', width: 24 },
      { header: '库存数量', key: 'quantity', width: 14 }
    ];
    for (const row of products) {
      productSheet.addRow({ name: row.name, spec: row.spec, quantity: row.quantity });
    }
    const buffer = await workbook.xlsx.writeBuffer();
    writeAudit(db, {
      requestId: request.id,
      actor: request.auth!.user,
      action: 'EXPORT_INVENTORY_XLSX',
      resourceType: 'EXPORT',
      resourceId: 'inventory.xlsx',
      result: 'SUCCESS',
      detail: `配件=${parts.length}，成品=${products.length}`
    });
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header(
      'Content-Disposition',
      `attachment; filename="inventory-${businessDate()}.xlsx"; filename*=UTF-8''${encodeURIComponent(`库存台账-${businessDate()}.xlsx`)}`
    );
    reply.header('Cache-Control', 'private, no-store');
    return reply.send(Buffer.from(buffer));
  });

  app.get('/exports/history', admin, async (request, reply) => {
    const rows = db.all<{
      id: string;
      action: string;
      actor_name: string;
      detail: string | null;
      created_at: string;
    }>(
      `SELECT id, action, actor_name, detail, created_at FROM audit_logs
       WHERE action LIKE 'EXPORT_%' ORDER BY created_at DESC LIMIT 50`
    );
    return ok(reply, request, {
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        actorName: row.actor_name,
        report: row.action.replace(/^EXPORT_/, '').replace(/_(XLSX|DOCX|PDF)$/, '').toLowerCase(),
        format: (row.action.match(/_(XLSX|DOCX|PDF)$/)?.[1] ?? '').toLowerCase(),
        detail: row.detail,
        createdAt: row.created_at
      }))
    });
  });

  // F（R19）采购 / 生产 / 质检 / 发货报表，统一走 xlsx、docx、pdf 三种格式。
  const reportQuery = z.object({
    format: z.enum(['xlsx', 'docx', 'pdf']).default('xlsx')
  });

  const builders: Array<{ key: string; title: string; spec: () => ReportSpec }> = [
    {
      key: 'purchases',
      title: '采购报表',
      spec: () => {
        const rows = db.all<Record<string, string | number>>(
          `SELECT po.purchase_no, o.order_no, po.supplier_name, pi.part_name, pi.spec, pi.quantity,
                  pi.unit_price_cents,
                  COALESCE((SELECT SUM(ar.quantity) FROM arrival_records ar WHERE ar.purchase_item_id = pi.id), 0) AS arrived,
                  po.created_at
           FROM purchase_orders po
           JOIN orders o ON o.id = po.order_id
           JOIN purchase_items pi ON pi.purchase_order_id = po.id
           ORDER BY po.created_at DESC`
        );
        return {
          key: 'purchases',
          title: '采购报表',
          columns: [
            { header: '采购单号', key: 'purchase_no', width: 16 },
            { header: '订单号', key: 'order_no', width: 16 },
            { header: '供应商', key: 'supplier_name', width: 18 },
            { header: '配件', key: 'part_name', width: 16 },
            { header: '规格', key: 'spec', width: 16 },
            { header: '采购数量', key: 'quantity', width: 8 },
            { header: '已到货', key: 'arrived', width: 8 },
            { header: '单价', key: 'unit_price', width: 9 },
            { header: '金额', key: 'amount', width: 10 },
            { header: '创建时间', key: 'created_at', width: 14 }
          ],
          rows: rows.map((row) => ({
            purchase_no: row.purchase_no,
            order_no: row.order_no,
            supplier_name: row.supplier_name,
            part_name: row.part_name,
            spec: row.spec,
            quantity: row.quantity,
            arrived: row.arrived,
            unit_price: fmtMoney(Number(row.unit_price_cents)),
            amount: fmtMoney(Number(row.unit_price_cents) * Number(row.quantity)),
            created_at: fmtTime(String(row.created_at))
          }))
        };
      }
    },
    {
      key: 'production',
      title: '生产报表',
      spec: () => {
        const rows = db.all<Record<string, string | number>>(
          `SELECT o.order_no, oi.product_name, oi.spec, d.name AS department, p.process_name, p.quantity,
                  COALESCE((SELECT SUM(f.quantity) FROM production_feedbacks f WHERE f.production_order_id = p.id), 0) AS produced,
                  p.unit_price_cents, p.due_date, p.created_at
           FROM production_orders p
           JOIN orders o ON o.id = p.order_id
           JOIN order_items oi ON oi.id = p.order_item_id
           JOIN departments d ON d.id = p.department_id
           ORDER BY p.created_at DESC`
        );
        return {
          key: 'production',
          title: '生产报表',
          columns: [
            { header: '订单号', key: 'order_no', width: 16 },
            { header: '产品', key: 'product_name', width: 18 },
            { header: '规格', key: 'spec', width: 14 },
            { header: '部门', key: 'department', width: 12 },
            { header: '工艺', key: 'process_name', width: 14 },
            { header: '计划数量', key: 'quantity', width: 8 },
            { header: '已反馈', key: 'produced', width: 8 },
            { header: '加工单价', key: 'unit_price', width: 9 },
            { header: '交期', key: 'due_date', width: 10 },
            { header: '创建时间', key: 'created_at', width: 14 }
          ],
          rows: rows.map((row) => ({
            order_no: row.order_no,
            product_name: row.product_name,
            spec: row.spec,
            department: row.department,
            process_name: row.process_name,
            quantity: row.quantity,
            produced: row.produced,
            unit_price: fmtMoney(Number(row.unit_price_cents)),
            due_date: row.due_date,
            created_at: fmtTime(String(row.created_at))
          }))
        };
      }
    },
    {
      key: 'qc',
      title: '质检报表',
      spec: () => {
        const rows = db.all<Record<string, string | number>>(
          `SELECT o.order_no, oi.product_name, q.inspected_qty, q.qualified_qty, q.unqualified_qty,
                  COALESCE(q.decision, '待判定') AS decision, u.display_name AS inspector, q.created_at
           FROM qc_records q
           JOIN production_orders p ON p.id = q.production_order_id
           JOIN orders o ON o.id = p.order_id
           JOIN order_items oi ON oi.id = p.order_item_id
           JOIN users u ON u.id = q.inspector_id
           ORDER BY q.created_at DESC`
        );
        const decisionLabels: Record<string, string> = {
          PASS: '放行',
          REWORK: '返工',
          SCRAP: '报废',
          待判定: '待判定'
        };
        return {
          key: 'qc',
          title: '质检报表',
          columns: [
            { header: '订单号', key: 'order_no', width: 16 },
            { header: '产品', key: 'product_name', width: 18 },
            { header: '送检数', key: 'inspected', width: 8 },
            { header: '合格数', key: 'qualified', width: 8 },
            { header: '不合格数', key: 'unqualified', width: 9 },
            { header: '判定', key: 'decision', width: 8 },
            { header: '检验员', key: 'inspector', width: 12 },
            { header: '检验时间', key: 'created_at', width: 14 }
          ],
          rows: rows.map((row) => ({
            order_no: row.order_no,
            product_name: row.product_name,
            inspected: row.inspected_qty,
            qualified: row.qualified_qty,
            unqualified: row.unqualified_qty,
            decision: decisionLabels[String(row.decision)] ?? row.decision,
            inspector: row.inspector,
            created_at: fmtTime(String(row.created_at))
          }))
        };
      }
    },
    {
      key: 'shipments',
      title: '发货报表',
      spec: () => {
        const rows = db.all<Record<string, string | number>>(
          `SELECT o.order_no, c.name AS customer_name, oi.product_name, oi.spec, s.quantity,
                  s.carrier, s.tracking_no, u.display_name AS operator, s.created_at
           FROM shipment_records s
           JOIN orders o ON o.id = s.order_id
           JOIN customers c ON c.id = o.customer_id
           JOIN order_items oi ON oi.id = s.order_item_id
           JOIN users u ON u.id = s.operator_id
           ORDER BY s.created_at DESC`
        );
        return {
          key: 'shipments',
          title: '发货报表',
          columns: [
            { header: '订单号', key: 'order_no', width: 16 },
            { header: '客户', key: 'customer_name', width: 18 },
            { header: '产品', key: 'product_name', width: 18 },
            { header: '规格', key: 'spec', width: 14 },
            { header: '发货数量', key: 'quantity', width: 8 },
            { header: '承运商', key: 'carrier', width: 12 },
            { header: '运单号', key: 'tracking_no', width: 16 },
            { header: '操作人', key: 'operator', width: 10 },
            { header: '发货时间', key: 'created_at', width: 14 }
          ],
          rows: rows.map((row) => ({
            order_no: row.order_no,
            customer_name: row.customer_name,
            product_name: row.product_name,
            spec: row.spec,
            quantity: row.quantity,
            carrier: row.carrier,
            tracking_no: row.tracking_no,
            operator: row.operator,
            created_at: fmtTime(String(row.created_at))
          }))
        };
      }
    }
  ];

  for (const builder of builders) {
    app.get(`/exports/${builder.key}`, admin, async (request: FastifyRequest, reply: FastifyReply) => {
      const query = validate(reportQuery, request.query);
      const format: ExportFormat = isExportFormat(query.format) ? query.format : 'xlsx';
      const spec = builder.spec();
      let buffer: Buffer;
      try {
        buffer = await buildExport(spec, format);
      } catch (error) {
        if ((error as Error).message === 'NO_CJK_FONT') {
          throw errors.feature(
            '当前系统缺少单字体中文文件（.ttf/.otf），无法生成 PDF；请改用 xlsx 或 docx，或通过 CJK_FONT_PATH 指定字体'
          );
        }
        throw error;
      }
      writeAudit(db, {
        requestId: request.id,
        actor: request.auth!.user,
        action: `EXPORT_${builder.key.toUpperCase()}_${format.toUpperCase()}`,
        resourceType: 'EXPORT',
        resourceId: `${builder.key}.${format}`,
        result: 'SUCCESS',
        detail: `行数=${spec.rows.length}，格式=${format}`
      });
      const filename = `${builder.title}-${businessDate()}.${format}`;
      reply.header('Content-Type', EXPORT_CONTENT_TYPES[format]);
      reply.header(
        'Content-Disposition',
        `attachment; filename="${builder.key}-${businessDate()}.${format}"; filename*=UTF-8''${encodeURIComponent(filename)}`
      );
      reply.header('Cache-Control', 'private, no-store');
      return reply.send(buffer);
    });
  }
}
