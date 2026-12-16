import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Boxes,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  Grid3X3,
  PackageCheck,
  Plus,
  ShoppingCart,
  ShieldCheck,
  Truck,
  Wallet,
  Warehouse
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { api } from '../../lib/api';
import { fmtDate, fmtDateTime, fmtMoney, fmtNumber, STATUS_TONE, today } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/hooks';
import { OrderDrillModal, SalesTrend, StatusDonut, type DonutGroupKey } from '../../components/DashboardCharts';
import type { DashboardSummary, OrderStatus } from '../../lib/types';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusPill,
  useToast
} from '../../components/ui';

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', hour12: false }).format(new Date())
  );
  if (hour < 6) return '夜班辛苦了';
  if (hour < 12) return '上午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function DashboardPage() {
  useDocumentTitle('业务看板');
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [drill, setDrill] = useState<DonutGroupKey | null>(null);
  const { data, loading, error, reload } = useAsync<DashboardSummary>(
    () => api.get('/dashboard/summary'),
    []
  );
  const isoDaysAgo = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const [range, setRange] = useState({ from: isoDaysAgo(29), to: today() });
  const [departmentId, setDepartmentId] = useState('');
  const analytics = useAsync<{
    orders: { created: number; completed: number; onTime: number; onTimeRate: number; avgLeadDays: number };
    profit: { profit: string; margin: string };
    quality: { inspected: number; rework: number; scrap: number; defectRate: number };
    execution: { packingQty: number; shipmentQty: number };
    departments: Array<{ id: string; name: string; tasks: number; produced: number }>;
  }>(
    () =>
      api.get(
        `/dashboard/analytics?from=${range.from}&to=${range.to}${departmentId ? `&departmentId=${departmentId}` : ''}`
      ),
    [range.from, range.to, departmentId]
  );
  const packingToday = useAsync<{ date: string; batches: number; quantity: number; orders: number }>(
    () => api.get('/packing/today'),
    []
  );
  const departments = useAsync<{ items: Array<{ id: string; name: string; category: string; active: boolean }> }>(
    () => api.get('/departments'),
    []
  );

  const statusCounts = useMemo(() => {
    const map = new Map<OrderStatus, number>();
    for (const row of data?.statusCounts ?? []) map.set(row.status, row.count);
    return map;
  }, [data]);

  if (loading && !data) {
    return (
      <div className="stack-lg">
        <div className="page-skeleton-hero" />
        <LoadingState rows={5} />
      </div>
    );
  }
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const completed = statusCounts.get('COMPLETED') ?? 0;
  const pending = (statusCounts.get('PENDING_PURCHASE') ?? 0) + (statusCounts.get('PURCHASING') ?? 0);
  const active =
    (statusCounts.get('IN_PRODUCTION') ?? 0) +
    (statusCounts.get('PENDING_QC') ?? 0) +
    (statusCounts.get('QC_DONE') ?? 0) +
    (statusCounts.get('PACKING') ?? 0) +
    (statusCounts.get('SHIPPING') ?? 0);
  const cancelled = statusCounts.get('CANCELLED') ?? 0;
  const shipping = statusCounts.get('SHIPPING') ?? 0;
  const executionTotal = Math.max(1, completed + active + pending);
  const completedPct = (completed / executionTotal) * 100;
  const activePct = (active / executionTotal) * 100;

  const quickActions = [
    { label: '新建订单', icon: Plus, to: '/admin/orders/new', tone: 'blue' },
    { label: '订单协同', icon: ClipboardList, to: '/admin/orders', tone: 'blue' },
    { label: '库存台账', icon: Warehouse, to: '/admin/inventory', tone: 'cyan' },
    { label: '生产任务', icon: Factory, to: '/admin/orders?status=IN_PRODUCTION', tone: 'indigo' },
    { label: '质检队列', icon: ShieldCheck, to: '/admin/orders?status=PENDING_QC', tone: 'violet' },
    { label: '包装任务', icon: PackageCheck, to: '/admin/orders?status=PACKING', tone: 'green' },
    { label: '确认发货', icon: Truck, to: '/admin/orders?status=SHIPPING', tone: 'orange' },
    { label: '更多应用', icon: Grid3X3, to: '/admin/master', tone: 'slate' }
  ] as const;

  const reports = [
    { label: '销售毛利分析', icon: BarChart3, to: '/admin/finance', tone: 'blue' },
    { label: '采购汇总', icon: ShoppingCart, to: '/admin/orders?status=PURCHASING', tone: 'cyan' },
    { label: '库存明细', icon: Warehouse, to: '/admin/inventory', tone: 'green' },
    { label: '生产进度', icon: Factory, to: '/admin/orders?status=IN_PRODUCTION', tone: 'indigo' },
    { label: '订单导出', icon: FileSpreadsheet, action: 'export', tone: 'orange' }
  ] as const;

  const exportOrders = async () => {
    try {
      const { blob, filename } = await api.download('/exports/orders.xlsx');
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('导出完成', filename);
    } catch (reason) {
      toast.error('导出失败', reason instanceof Error ? reason.message : '请稍后重试');
    }
  };

  return (
    <div className="erp-dashboard">
      <section className="erp-hero">
        <div className="erp-hero-copy">
          <span className="erp-eyebrow">FACTORY OPERATIONS</span>
          <h1>
            {greeting()}，{user?.displayName ?? '管理员'} <span className="erp-wave">👋</span>
          </h1>
          <p>欢迎使用厂序 FactoryFlow · 工厂业务协同管理系统</p>
          <div className="erp-hero-meta">
            <span>北京时间 {today()}</span>
            <span className="erp-meta-dot" />
            <span>{fmtNumber(data.activeOrders)} 张订单在流转</span>
            <span className="erp-meta-dot" />
            <span>{fmtNumber(data.production.activeTasks)} 个生产任务进行中</span>
          </div>
        </div>
        <div className="erp-hero-art" aria-hidden="true">
          <span className="erp-art-ring erp-art-ring-a" />
          <span className="erp-art-ring erp-art-ring-b" />
          <span className="erp-art-card">
            <Factory size={34} />
            <small>FactoryFlow</small>
          </span>
          <span className="erp-art-chip erp-art-chip-a">订单 · 采购 · 生产</span>
          <span className="erp-art-chip erp-art-chip-b">质检 · 包装 · 发货</span>
        </div>
      </section>

      <section className="erp-kpi-grid">
        <article className="erp-kpi">
          <div className="erp-kpi-top">
            <span className="erp-kpi-icon erp-tone-blue"><Wallet size={18} /></span>
            <span>累计销售额</span>
          </div>
          <strong className="erp-kpi-value">{fmtMoney(data.profit.sales)}</strong>
          <div className="erp-kpi-foot">
            <span className="erp-up">本月新增 {data.monthly.orderCount} 单</span>
            <span>全周期累计</span>
          </div>
        </article>
        <article className="erp-kpi">
          <div className="erp-kpi-top">
            <span className="erp-kpi-icon erp-tone-cyan"><ShoppingCart size={18} /></span>
            <span>累计采购额</span>
          </div>
          <strong className="erp-kpi-value">{fmtMoney(data.profit.purchaseCost)}</strong>
          <div className="erp-kpi-foot">
            <span className="erp-up">本月采购 {fmtMoney(data.monthly.purchaseCents / 100)}</span>
            <span>成本口径</span>
          </div>
        </article>
        <article className="erp-kpi">
          <div className="erp-kpi-top">
            <span className="erp-kpi-icon erp-tone-indigo"><Boxes size={18} /></span>
            <span>库存总量</span>
          </div>
          <strong className="erp-kpi-value">
            {fmtNumber(data.inventory.partQuantity + data.inventory.productQuantity)}
          </strong>
          <div className="erp-kpi-foot">
            <span className="erp-up">配件 {data.inventory.partKinds} 类</span>
            <span>成品 {data.inventory.productKinds} 类</span>
          </div>
        </article>
        <article className="erp-kpi">
          <div className="erp-kpi-top">
            <span className="erp-kpi-icon erp-tone-orange"><Truck size={18} /></span>
            <span>待发货订单</span>
          </div>
          <strong className="erp-kpi-value">{fmtNumber(shipping)}</strong>
          <div className="erp-kpi-foot">
            <span className="erp-up">物流确认后完成发货</span>
          </div>
        </article>
        <article className="erp-kpi">
          <div className="erp-kpi-top">
            <span className="erp-kpi-icon erp-tone-green"><ClipboardList size={18} /></span>
            <span>订单总数</span>
          </div>
          <strong className="erp-kpi-value">{fmtNumber(data.totalOrders)}</strong>
          <div className="erp-kpi-foot">
            <span className="erp-up">本月新增 {data.monthly.orderCount}</span>
            <span>已完成 {completed}</span>
          </div>
        </article>
      </section>

      <section className="erp-panel erp-quick-panel">
        <div className="erp-panel-head">
          <div>
            <h2>快捷入口</h2>
            <p>从建单到发货，进入你当前要处理的工作台</p>
          </div>
          <span className="erp-panel-note">共 {quickActions.length} 项</span>
        </div>
        <div className="erp-quick-grid">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                className="erp-quick-item"
                onClick={() => navigate(action.to)}
              >
                <span className={`erp-quick-icon erp-tone-${action.tone}`}><Icon size={21} /></span>
                <span>{action.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="erp-panel" style={{ marginBottom: 18 }}>
        <div className="erp-panel-head">
          <div>
            <h2>经营分析</h2>
            <p>按创建时间与生产部门筛选；指标与全量汇总分开计算</p>
          </div>
          <span className="erp-legend-inline">
            <PackageCheck size={14} /> 今日包装 {packingToday.data?.quantity ?? 0} 件 / {packingToday.data?.batches ?? 0} 批
          </span>
        </div>
        <div className="filter-bar" style={{ marginBottom: 12 }}>
          <label className="muted-note">
            从{' '}
            <input
              type="date"
              value={range.from}
              max={range.to}
              onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))}
            />
          </label>
          <label className="muted-note">
            到{' '}
            <input
              type="date"
              value={range.to}
              min={range.from}
              onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))}
            />
          </label>
          <select
            className="filter-native"
            value={departmentId}
            onChange={(event) => setDepartmentId(event.target.value)}
            aria-label="按生产部门筛选"
          >
            <option value="">全部生产部门</option>
            {(departments.data?.items ?? [])
              .filter((department) => department.active && department.category === 'PRODUCTION')
              .map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
          </select>
        </div>
        {analytics.data ? (
          <div className="erp-kpi-grid">
            <article className="erp-kpi">
              <div className="erp-kpi-top">
                <span className="erp-kpi-icon erp-tone-green"><ClipboardList size={18} /></span>
                <span>按期交付率</span>
              </div>
              <strong className="erp-kpi-value">{analytics.data.orders.onTimeRate}%</strong>
              <div className="erp-kpi-foot">
                <span>完成 {analytics.data.orders.completed} 单</span>
                <span>按期 {analytics.data.orders.onTime} 单</span>
              </div>
            </article>
            <article className="erp-kpi">
              <div className="erp-kpi-top">
                <span className="erp-kpi-icon erp-tone-blue"><Truck size={18} /></span>
                <span>平均交付周期</span>
              </div>
              <strong className="erp-kpi-value">{analytics.data.orders.avgLeadDays} 天</strong>
              <div className="erp-kpi-foot">
                <span>创建 {analytics.data.orders.created} 单</span>
                <span>分析区间 {range.from} ~ {range.to}</span>
              </div>
            </article>
            <article className="erp-kpi">
              <div className="erp-kpi-top">
                <span className="erp-kpi-icon erp-tone-violet"><ShieldCheck size={18} /></span>
                <span>不良率</span>
              </div>
              <strong className="erp-kpi-value">{analytics.data.quality.defectRate}%</strong>
              <div className="erp-kpi-foot">
                <span>返工 {analytics.data.quality.rework} 件</span>
                <span>报废 {analytics.data.quality.scrap} 件</span>
              </div>
            </article>
            <article className="erp-kpi">
              <div className="erp-kpi-top">
                <span className="erp-kpi-icon erp-tone-cyan"><Wallet size={18} /></span>
                <span>区间利润</span>
              </div>
              <strong className="erp-kpi-value">{fmtMoney(analytics.data.profit.profit)}</strong>
              <div className="erp-kpi-foot">
                <span>毛利率 {analytics.data.profit.margin}%</span>
                <span>包装 {analytics.data.execution.packingQty} / 发货 {analytics.data.execution.shipmentQty}</span>
              </div>
            </article>
          </div>
        ) : (
          <p className="muted-note">{analytics.error ? '分析数据读取失败' : '正在汇总分析…'}</p>
        )}
      </section>

      <section className="erp-chart-grid">
        <article className="erp-panel erp-trend-panel">
          <div className="erp-panel-head">
            <div>
              <h2>销售趋势</h2>
              <p>近 6 个月订单销售额与采购成本（元）</p>
            </div>
            <span className="erp-legend-inline">
              <i className="erp-dot erp-dot-blue" /> 销售额
              <i className="erp-dot erp-dot-cyan" /> 采购额
            </span>
          </div>
          <SalesTrend rows={data.salesTrend} />

        </article>

        <article className="erp-panel erp-donut-panel">
          <div className="erp-panel-head">
            <div>
              <h2>订单执行情况</h2>
              <p>当前订单状态分布</p>
            </div>
          </div>
          <StatusDonut
            counts={{
              completed,
              active,
              pending
            }}
            onDrill={(key) => setDrill(key)}
          />
        </article>

        <article className="erp-panel erp-alert-panel">
          <div className="erp-panel-head">
            <div>
              <h2>库存预警</h2>
              <p>低于安全线 10 的配件/成品</p>
            </div>
            <button type="button" className="erp-text-link" onClick={() => navigate('/admin/inventory')}>
              全部库存 <ArrowRight size={13} />
            </button>
          </div>
          {data.inventoryAlerts.length === 0 ? (
            <div className="erp-alert-empty">
              <Boxes size={22} />
              <span>当前库存充足，没有低于安全线的物料。</span>
            </div>
          ) : (
            <div className="erp-alert-list">
              {data.inventoryAlerts.map((item) => (
                <button key={`${item.type}-${item.name}-${item.spec}`} type="button" className="erp-alert-row" onClick={() => navigate('/admin/inventory')}>
                  <span className={`erp-alert-mark ${item.quantity === 0 ? 'is-danger' : item.quantity <= 5 ? 'is-warn' : ''}`}>
                    {item.type === 'PART' ? <Boxes size={15} /> : <Warehouse size={15} />}
                  </span>
                  <span className="erp-alert-copy">
                    <strong>{item.name}</strong>
                    <small>{item.spec || '无规格'} · {item.type === 'PART' ? '配件' : '成品'}</small>
                  </span>
                  <span className="erp-alert-qty">
                    <strong>{item.quantity}</strong>
                    <small>安全线 {item.threshold}</small>
                  </span>
                  <span className={item.quantity === 0 ? 'erp-badge erp-badge-danger' : 'erp-badge erp-badge-warn'}>
                    {item.quantity === 0 ? '缺货' : '库存不足'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className="erp-bottom-grid">
        <article className="erp-panel erp-notice-panel">
          <div className="erp-panel-head">
            <div>
              <h2>系统公告</h2>
              <p>关键业务事件与到期提醒</p>
            </div>
            <button type="button" className="erp-text-link" onClick={() => navigate('/admin/notifications')}>
              更多 <ArrowRight size={13} />
            </button>
          </div>
          {data.recentNotifications.length === 0 ? (
            <p className="erp-muted-line">暂无系统公告。到货、生产反馈、质检和订单完成会出现在这里。</p>
          ) : (
            <div className="erp-notice-list">
              {data.recentNotifications.map((notice) => (
                <button key={notice.id} type="button" className="erp-notice-row" onClick={() => navigate('/admin/notifications')}>
                  <span className={`erp-notice-dot ${notice.readAt ? '' : 'is-unread'}`} />
                  <span className="erp-notice-copy">
                    <strong>{notice.title}</strong>
                    <small>{notice.body}</small>
                  </span>
                  <time>{fmtDateTime(notice.createdAt).slice(5, 10)}</time>
                </button>
              ))}
            </div>
          )}
        </article>

        <article className="erp-panel erp-report-panel">
          <div className="erp-panel-head">
            <div>
              <h2>常用报表</h2>
              <p>从真实业务表读取，跳转即用</p>
            </div>
          </div>
          <div className="erp-report-grid">
            {reports.map((report) => {
              const Icon = report.icon;
              return (
                <button
                  key={report.label}
                  type="button"
                  className="erp-report-item"
                  onClick={() => {
                    if ('action' in report) void exportOrders();
                    else navigate(report.to);
                  }}
                >
                  <span className={`erp-report-icon erp-tone-${report.tone}`}><Icon size={20} /></span>
                  <span>{report.label}</span>
                </button>
              );
            })}
          </div>
        </article>

        <article className="erp-panel erp-production-panel">
          <div className="erp-panel-head">
            <div>
              <h2>生产进度</h2>
              <p>已下发且未完成质检的任务</p>
            </div>
            <button type="button" className="erp-text-link" onClick={() => navigate('/admin/orders?status=IN_PRODUCTION')}>
              查看 <ArrowRight size={13} />
            </button>
          </div>
          {data.production.progress.length === 0 ? (
            <div className="erp-alert-empty"><Factory size={22} /><span>暂无进行中的生产任务。</span></div>
          ) : (
            <div className="erp-production-list">
              {data.production.progress.slice(0, 4).map((task) => (
                <button key={`${task.orderId}-${task.processName}`} type="button" className="erp-production-row" onClick={() => navigate(`/admin/orders/${task.orderId}`)}>
                  <span className="erp-production-head">
                    <strong className="mono">{task.orderNo}</strong>
                    <small>{task.productName} · {task.departmentName}</small>
                    <em>{task.producedQty}/{task.quantity}</em>
                  </span>
                  <span className="erp-progress-track"><span style={{ width: `${Math.max(3, task.percent)}%` }} /></span>
                  <span className="erp-production-foot"><small>{task.processName}</small><small>{task.percent}%</small></span>
                </button>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className="erp-panel erp-orders-panel">
        <div className="erp-panel-head">
          <div>
            <h2>最近订单</h2>
            <p>最新创建的业务订单</p>
          </div>
          <div className="erp-panel-actions">
            <Button variant="ghost" size="sm" onClick={() => navigate('/admin/orders')}>
              全部订单 <ArrowRight size={13} />
            </Button>
            <Button size="sm" icon={<Plus size={14} />} onClick={() => navigate('/admin/orders/new')}>
              新建订单
            </Button>
          </div>
        </div>
        {data.recentOrders.length === 0 ? (
          <EmptyState
            title="还没有订单"
            description="创建第一张合成订单，开始完整闭环演示。"
            icon={<ClipboardList size={26} />}
            action={<Button size="sm" icon={<Plus size={14} />} onClick={() => navigate('/admin/orders/new')}>新建订单</Button>}
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table erp-table">
              <thead>
                <tr>
                  <th>订单号</th>
                  <th>客户 / 产品</th>
                  <th>数量</th>
                  <th>交期</th>
                  <th>状态</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.recentOrders.map((order) => (
                  <tr key={order.id} onClick={() => navigate(`/admin/orders/${order.id}`)} className="row-clickable">
                    <td className="mono">{order.orderNo}</td>
                    <td><strong>{order.customerName}</strong><span className="cell-sub">{order.productName}</span></td>
                    <td className="num">{order.quantity}</td>
                    <td>{fmtDate(order.dueDate)}</td>
                    <td><StatusPill status={order.status} label={order.statusLabel} tone={STATUS_TONE[order.status]} /></td>
                    <td className="row-arrow"><ArrowRight size={15} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="erp-footnote">
        <Bell size={13} /> 看板数据来自真实业务表，统计时间为 {fmtDateTime(new Date().toISOString())}（北京时间）。
      </p>
      <OrderDrillModal group={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
