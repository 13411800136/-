import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import { fmtDate, STATUS_TONE } from '../lib/format';
import { useAsync } from '../lib/hooks';
import type { OrderStatus } from '../lib/types';
import { Modal, StatusPill } from './ui';

export type DonutGroupKey = 'completed' | 'active' | 'pending';

export const DONUT_GROUPS: Record<DonutGroupKey, { label: string; statuses: OrderStatus[] }> = {
  completed: { label: '已完成', statuses: ['COMPLETED'] },
  active: {
    label: '执行中',
    statuses: ['IN_PRODUCTION', 'PENDING_QC', 'QC_DONE', 'PACKING', 'SHIPPING']
  },
  pending: { label: '待执行', statuses: ['PENDING_PURCHASE', 'PURCHASING'] }
};

export interface SalesTrendRow {
  month: string;
  salesCents: number;
  purchaseCents: number;
}

function monthLabel(month: string): string {
  return `${Number(month.slice(5))}月`;
}

function compactMoney(cents: number): string {
  const yuan = cents / 100;
  if (yuan >= 100_000_000) return `${(yuan / 100_000_000).toFixed(2)}亿`;
  if (yuan >= 10_000) return `${(yuan / 10_000).toFixed(1)}万`;
  return `¥${Math.round(yuan).toLocaleString('zh-CN')}`;
}

function moneyFull(cents: number): string {
  return `¥${(cents / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface ChartPoint {
  x: number;
  y: number;
  value: number;
}

function buildPoints(values: number[], max: number): ChartPoint[] {
  const width = 640;
  const height = 220;
  const pad = 28;
  const step = (width - pad * 2) / Math.max(1, values.length - 1);
  const usable = height - pad * 2;
  return values.map((value, index) => ({
    x: pad + index * step,
    y: height - pad - (value / Math.max(max, 1)) * usable,
    value
  }));
}

export function SalesTrend({ rows }: { rows: SalesTrendRow[] }) {
  const [pointer, setPointer] = useState<{ x: number; index: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingXRef = useRef<number | null>(null);
  const max = useMemo(() => Math.max(...rows.flatMap((row) => [row.salesCents, row.purchaseCents]), 1), [rows]);
  const sales = useMemo(() => buildPoints(rows.map((row) => row.salesCents), max), [rows, max]);
  const purchase = useMemo(() => buildPoints(rows.map((row) => row.purchaseCents), max), [rows, max]);
  const salesLine = sales.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const purchaseLine = purchase.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const areaPath = `${sales.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')} L612,220 L28,220 Z`;
  const activeIndex = pointer?.index ?? null;
  const active = activeIndex !== null ? rows[activeIndex] : null;
  const activePurchase = activeIndex !== null ? purchase[activeIndex] : null;
  const guideX = pointer?.x ?? null;

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const updatePointer = (x: number) => {
    pendingXRef.current = x;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const nextX = pendingXRef.current;
      if (nextX === null) return;
      const step = (640 - 56) / Math.max(1, rows.length - 1);
      const index = Math.min(rows.length - 1, Math.max(0, Math.round((nextX - 28) / step)));
      setPointer({ x: nextX, index });
    });
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(612, Math.max(28, ((event.clientX - rect.left) / rect.width) * 640));
    updatePointer(x);
  };

  const onPointerLeave = () => {
    pendingXRef.current = null;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setPointer(null);
  };

  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = (640 - 56) / Math.max(1, rows.length - 1);
    const baseIndex = activeIndex ?? Math.round((640 - 28) / step);
    const nextIndex = Math.min(rows.length - 1, Math.max(0, baseIndex + (event.key === 'ArrowRight' ? 1 : -1)));
    setPointer({ x: 28 + nextIndex * step, index: nextIndex });
  };

  return (
    <div className="erp-trend-chart">
      <svg
        viewBox="0 0 640 220"
        role="img"
        aria-label="近 6 个月销售趋势，移动鼠标或使用左右方向键查看每月数值"
        className="erp-trend-svg"
        tabIndex={0}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        onPointerDown={onPointerMove}
        onKeyDown={onKeyDown}
        onBlur={() => setPointer(null)}
      >
        <defs>
          <linearGradient id="erpAreaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.2" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3].map((line) => (
          <line key={line} x1="28" x2="612" y1={28 + line * 54} y2={28 + line * 54} className="erp-chart-gridline" />
        ))}
        {[0, 1, 2].map((line) => (
          <text key={`axis-${line}`} x="2" y={32 + line * 54} className="erp-chart-label erp-chart-axis">
            {compactMoney(max * (1 - line / 2))}
          </text>
        ))}
        <path d={areaPath} fill="url(#erpAreaFill)" className="erp-chart-area" />
        <polyline points={purchaseLine} className="erp-chart-line erp-chart-line-purchase" />
        <polyline points={salesLine} pathLength={1} className="erp-chart-line erp-chart-line-sales" />
        {sales.map((point, index) => (
          <circle
            key={rows[index]?.month ?? index}
            cx={point.x}
            cy={point.y}
            r={activeIndex === index ? 5 : 3.5}
            className={`erp-chart-dot${activeIndex === index ? ' is-hover' : ''}`}
          />
        ))}
        {rows.map((row, index) => (
          <text key={row.month} x={28 + index * 116.8} y="212" className="erp-chart-label">
            {monthLabel(row.month)}
          </text>
        ))}
        {guideX !== null && activePurchase ? (
          <g className="erp-chart-tooltip" pointerEvents="none">
            <line x1={guideX} x2={guideX} y1="24" y2="196" className="erp-chart-guide" />
            <circle cx={activePurchase.x} cy={activePurchase.y} r="4" className="erp-chart-dot is-hover is-purchase" />
          </g>
        ) : null}
      </svg>
      {active && guideX !== null ? (
        <div
          className="erp-chart-tooltip-html"
          role="status"
          aria-live="polite"
          style={{ '--tip-x': `${(guideX / 640) * 100}%` } as CSSProperties}
        >
          <strong>
            {monthLabel(active.month)} <span>· 近 6 个月</span>
          </strong>
          <div className="erp-chart-tooltip-html-row">
            <i className="is-sales" />
            <span>销售额</span>
            <b>{moneyFull(active.salesCents)}</b>
          </div>
          <div className="erp-chart-tooltip-html-row">
            <i className="is-purchase" />
            <span>采购额</span>
            <b>{moneyFull(active.purchaseCents)}</b>
          </div>
        </div>
      ) : null}
      <p className="erp-chart-hint">鼠标移入折线可查看每月金额</p>
    </div>
  );

}

export function StatusDonut({
  counts,
  onDrill
}: {
  counts: Record<DonutGroupKey, number>;
  onDrill: (key: DonutGroupKey) => void;
}) {
  const [hover, setHover] = useState<DonutGroupKey | null>(null);
  const total = counts.completed + counts.active + counts.pending;
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const keys: DonutGroupKey[] = ['completed', 'active', 'pending'];
  let offset = 0;
  const segments = keys.map((key) => {
    const length = total > 0 ? (counts[key] / total) * circumference : 0;
    const segment = { key, length, offset };
    offset += length;
    return segment;
  });

  return (
    <div className="erp-donut-wrap">
      <div className={`erp-donut erp-donut-svg${hover ? ' is-hovering' : ''}`}>
        <svg
          viewBox="0 0 140 140"
          role="img"
          aria-label={`订单执行情况：已完成 ${counts.completed}，执行中 ${counts.active}，待执行 ${counts.pending}`}
        >
          <circle cx="70" cy="70" r={radius} fill="none" stroke="var(--line)" strokeWidth="14" opacity="0.55" />
          {segments.map((segment) => {
            const group = DONUT_GROUPS[segment.key];
            const isHover = hover === segment.key;
            return (
              <circle
                key={segment.key}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                className={`erp-donut-seg is-${segment.key}${isHover ? ' is-hover' : ''}`}
                strokeWidth={isHover ? 19 : 14}
                strokeDasharray={`${Math.max(0, segment.length - (segment.length > 4 ? 2 : 0))} ${circumference}`}
                strokeDashoffset={-segment.offset}
                transform="rotate(-90 70 70)"
                role="button"
                tabIndex={0}
                aria-label={`${group.label} ${counts[segment.key]} 单，点击查看订单`}
                onMouseEnter={() => setHover(segment.key)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onDrill(segment.key)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onDrill(segment.key);
                  }
                }}
              />
            );
          })}
          <text x="70" y="66" textAnchor="middle" className="erp-donut-label">
            {hover ? DONUT_GROUPS[hover].label : '订单总数'}
          </text>
          <text x="70" y="90" textAnchor="middle" className="erp-donut-total">
            {hover ? counts[hover] : total}
          </text>
          {hover ? (
            <text x="70" y="105" textAnchor="middle" className="erp-donut-hint">
              点击查看订单
            </text>
          ) : null}
        </svg>
      </div>
      <div className="erp-donut-legend">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            className={`erp-donut-legend-row${hover === key ? ' is-hover' : ''}`}
            onMouseEnter={() => setHover(key)}
            onMouseLeave={() => setHover(null)}
            onClick={() => onDrill(key)}
          >
            <i className={`erp-dot erp-dot-${key}`} />
            <span>{DONUT_GROUPS[key].label}</span>
            <strong>{counts[key]}</strong>
            <small>{total > 0 ? Math.round((counts[key] / total) * 100) : 0}%</small>
          </button>
        ))}
        <p className="erp-muted-line">悬停查看占比，点击色环或图例可查看对应订单。</p>
      </div>
    </div>
  );
}

interface DrillOrder {
  id: string;
  orderNo: string;
  customerName: string;
  productName: string;
  quantity: number;
  dueDate: string;
  status: OrderStatus;
  statusLabel: string;
}

export function OrderDrillModal({
  group,
  onClose
}: {
  group: DonutGroupKey | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const statuses = group ? DONUT_GROUPS[group].statuses : [];
  const { data, loading, error } = useAsync<{ items: DrillOrder[] }>(
    async () => {
      if (!group) return { items: [] };
      const result = await api.get<{ items: DrillOrder[] }>('/orders?pageSize=100');
      return { items: result.items.filter((row) => statuses.includes(row.status)).slice(0, 12) };
    },
    [group]
  );

  return (
    <Modal
      open={Boolean(group)}
      onClose={onClose}
      title={group ? `${DONUT_GROUPS[group].label}订单` : '订单'}
      subtitle="按看板口径筛选，最多显示 12 单"
      size="lg"
    >
      {loading ? <p className="muted-note">正在读取订单…</p> : null}
      {error ? <p className="field-error">读取失败，请稍后重试。</p> : null}
      {!loading && !error && (data?.items.length ?? 0) === 0 ? <p className="muted-note">该口径下暂无订单。</p> : null}
      {(data?.items.length ?? 0) > 0 ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>订单号</th>
                <th>客户 / 产品</th>
                <th className="num">数量</th>
                <th>交期</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((order) => (
                <tr
                  key={order.id}
                  className="row-clickable"
                  onClick={() => {
                    onClose();
                    navigate(`/admin/orders/${order.id}`);
                  }}
                >
                  <td className="mono">{order.orderNo}</td>
                  <td>
                    <strong>{order.customerName}</strong>
                    <span className="cell-sub">{order.productName}</span>
                  </td>
                  <td className="num">{order.quantity}</td>
                  <td>{fmtDate(order.dueDate)}</td>
                  <td>
                    <StatusPill status={order.status} label={order.statusLabel} tone={STATUS_TONE[order.status]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="erp-drill-foot">
        <button
          type="button"
          className="text-link"
          onClick={() => {
            onClose();
            navigate('/admin/orders');
          }}
        >
          打开订单协同 <ArrowRight size={13} />
        </button>
      </div>
    </Modal>
  );
}