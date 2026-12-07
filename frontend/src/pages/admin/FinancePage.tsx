import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, CircleDollarSign, Eye, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { fmtDateTime, fmtMoney, STATUS_TONE } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/hooks';
import type { OrderStatus } from '../../lib/types';
import { Button, Card, EmptyState, ErrorState, LoadingState, Modal, PageHeader, Select, StatusPill, useToast } from '../../components/ui';

interface FinanceOrder {
  id: string;
  orderNo: string;
  customerName: string;
  status: OrderStatus;
  statusLabel: string;
  cancelled: boolean;
  dueDate: string;
  createdAt: string;
  quantity: number;
  sales: string;
  purchaseCost: string;
  productionCost: string;
  profit: string;
  margin: string;
  salesCents: number;
  purchaseCents: number;
  productionCents: number;
  profitCents: number;
}

interface PeriodReport {
  period: string;
  orders: number;
  sales: string;
  purchaseCost: string;
  productionCost: string;
  profit: string;
  margin: string;
  salesCents: number;
  purchaseCents: number;
  productionCents: number;
  profitCents: number;
}

function beijingPeriodOf(iso: string, mode: 'monthly' | 'yearly'): string {
  const date = new Date(Date.parse(iso) + 8 * 60 * 60 * 1000);
  if (mode === 'yearly') return String(date.getUTCFullYear());
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

interface FinanceSummary {
  generatedAt: string;
  businessDate: string;
  scopeNote: string;
  periods?: { monthly: PeriodReport[]; yearly: PeriodReport[] };
  periodScopeNote?: string;
  totals: {
    orders: number;
    cancelledOrders: number;
    sales: string;
    purchaseCost: string;
    productionCost: string;
    profit: string;
    margin: string;
    salesCents: number;
    purchaseCents: number;
    productionCents: number;
    profitCents: number;
  };
  orders: FinanceOrder[];
}

export function FinancePage() {
  useDocumentTitle('订单流水');
  const navigate = useNavigate();
  const toast = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [reportMode, setReportMode] = useState<'monthly' | 'yearly'>('monthly');
  const [monthCount, setMonthCount] = useState(12);
  const [selectedPeriod, setSelectedPeriod] = useState<{
    row: PeriodReport;
    mode: 'monthly' | 'yearly';
  } | null>(null);
  const summary = useAsync<FinanceSummary>(
    () => api.get(`/finance/summary?months=${monthCount}`),
    [monthCount]
  );

  const refresh = async () => {
    setRefreshing(true);
    try {
      await summary.reload();
      toast.success('已刷新', '数据来自当前业务表实时汇总');
    } catch (reason) {
      toast.error('刷新失败', errorMessage(reason));
    } finally {
      setRefreshing(false);
    }
  };

  const data = summary.data;
  const totals = data?.totals;
  const maxCents = totals ? Math.max(totals.salesCents, 1) : 1;
  const reportRows = (reportMode === 'monthly' ? data?.periods?.monthly : data?.periods?.yearly) ?? [];
  const maxReportSales = Math.max(...reportRows.map((row) => row.salesCents), 1);
  const currentPeriod = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' }).slice(0, reportMode === 'monthly' ? 7 : 4);
  const reportLabel = (period: string) => (reportMode === 'monthly' ? `${period.slice(5)}月` : `${period}年`);
  const selectedOrders = selectedPeriod && data
    ? data.orders.filter(
        (order) =>
          !order.cancelled &&
          beijingPeriodOf(order.createdAt, selectedPeriod.mode) === selectedPeriod.row.period
      )
    : [];
  const openPeriod = (row: PeriodReport) => setSelectedPeriod({ row, mode: reportMode });

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow="ORDER CASH FLOW"
        title="订单流水"
        description="按订单实时汇总销售额、采购成本与已反馈生产完成量成本；撤销订单单独列出，不计入合计。"
        actions={
          <>
            <Button variant="secondary" icon={<RefreshCw size={16} />} loading={refreshing} onClick={() => void refresh()}>
              刷新
            </Button>
            <Button variant="ghost" icon={<ArrowRight size={16} />} onClick={() => navigate('/admin')}>
              返回看板
            </Button>
          </>
        }
      />

      {summary.loading && !data ? (
        <LoadingState rows={6} />
      ) : summary.error && !data ? (
        <ErrorState error={summary.error} onRetry={summary.reload} />
      ) : !data || !totals ? (
        <EmptyState title="暂无流水数据" description="创建订单后，这里会按订单汇总实时成本与利润。" />
      ) : (
        <>
          <div className="kpi-grid finance-kpis">
            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">销售额</span>
                <span className="kpi-icon kpi-icon-teal">
                  <TrendingUp size={16} />
                </span>
              </div>
              <strong className="kpi-value kpi-money">{fmtMoney(totals.sales)}</strong>
              <span className="kpi-foot">{totals.orders} 张有效订单</span>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">采购成本</span>
                <span className="kpi-icon kpi-icon-orange">
                  <TrendingDown size={16} />
                </span>
              </div>
              <strong className="kpi-value kpi-money">{fmtMoney(totals.purchaseCost)}</strong>
              <span className="kpi-foot">来自采购单快照</span>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span className="kpi-label">生产完成成本</span>
                <span className="kpi-icon kpi-icon-blue">
                  <CircleDollarSign size={16} />
                </span>
              </div>
              <strong className="kpi-value kpi-money">{fmtMoney(totals.productionCost)}</strong>
              <span className="kpi-foot">仅计入已反馈完成量</span>
            </div>
            <div className="kpi-card kpi-ink">
              <div className="kpi-head">
                <span className="kpi-label">预计利润</span>
                <span className="kpi-icon">
                  <CircleDollarSign size={16} />
                </span>
              </div>
              <strong className={`kpi-value kpi-money ${totals.profitCents < 0 ? 'negative' : ''}`}>
                {fmtMoney(totals.profit)}
              </strong>
              <span className="kpi-foot">毛利率 {totals.margin}%</span>
            </div>
          </div>

          <Card>
            <div className="finance-waterfall" aria-label="销售额到利润的构成">
              <div className="finance-bar">
                <span className="finance-bar-label">销售额</span>
                <div className="finance-bar-track">
                  <span className="finance-bar-fill tone-sales" style={{ width: '100%' }} />
                </div>
                <strong className="finance-bar-value">{fmtMoney(totals.sales)}</strong>
              </div>
              <div className="finance-bar">
                <span className="finance-bar-label">采购成本</span>
                <div className="finance-bar-track">
                  <span
                    className="finance-bar-fill tone-cost"
                    style={{ width: `${Math.min(100, (totals.purchaseCents / maxCents) * 100)}%` }}
                  />
                </div>
                <strong className="finance-bar-value">− {fmtMoney(totals.purchaseCost)}</strong>
              </div>
              <div className="finance-bar">
                <span className="finance-bar-label">生产成本</span>
                <div className="finance-bar-track">
                  <span
                    className="finance-bar-fill tone-cost"
                    style={{ width: `${Math.min(100, (totals.productionCents / maxCents) * 100)}%` }}
                  />
                </div>
                <strong className="finance-bar-value">− {fmtMoney(totals.productionCost)}</strong>
              </div>
              <div className="finance-bar finance-bar-total">
                <span className="finance-bar-label">预计利润</span>
                <div className="finance-bar-track">
                  <span
                    className={`finance-bar-fill ${totals.profitCents < 0 ? 'tone-negative' : 'tone-profit'}`}
                    style={{ width: `${Math.min(100, (Math.abs(totals.profitCents) / maxCents) * 100)}%` }}
                  />
                </div>
                <strong className="finance-bar-value">{fmtMoney(totals.profit)}</strong>
              </div>
            </div>
            <p className="muted-note">{data.scopeNote}</p>
          </Card>

          <Card className="finance-report-card">
            <div className="finance-report-head">
              <div>
                <h2 className="finance-report-title"><BarChart3 size={17} /> 月度 / 年度流水</h2>
                <p>{data.periodScopeNote ?? '按创建时间汇总有效订单的销售额、成本与利润。'}</p>
              </div>
              {reportMode === 'monthly' ? (
                <label className="finance-report-range">
                  <span>显示范围</span>
                  <Select
                    value={monthCount}
                    onChange={(event) => {
                      setMonthCount(Number(event.target.value));
                      setSelectedPeriod(null);
                    }}
                    aria-label="选择月度流水显示月份数量"
                  >
                    <option value={3}>近 3 个月</option>
                    <option value={6}>近 6 个月</option>
                    <option value={12}>近 12 个月</option>
                    <option value={24}>近 24 个月</option>
                  </Select>
                </label>
              ) : null}
              <div className="finance-report-switch" role="tablist" aria-label="流水报表周期">
                <button
                  type="button"
                  role="tab"
                  aria-selected={reportMode === 'monthly'}
                  className={reportMode === 'monthly' ? 'is-active' : ''}
                  onClick={() => {
                    setReportMode('monthly');
                    setSelectedPeriod(null);
                  }}
                >
                  月度
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={reportMode === 'yearly'}
                  className={reportMode === 'yearly' ? 'is-active' : ''}
                  onClick={() => {
                    setReportMode('yearly');
                    setSelectedPeriod(null);
                  }}
                >
                  年度
                </button>
              </div>
            </div>
            <div className="finance-report-legend" aria-label="流水图表颜色说明">
              <span><i className="finance-report-legend-dot is-sales" />销售额（右侧数值）</span>
              <span><i className="finance-report-legend-dot is-profit" />利润（绿色）</span>
              <span className="finance-report-legend-note">点击月份行查看当月明细</span>
            </div>
            <div className="finance-report-grid">
              <div className="finance-report-chart" aria-label={reportMode === 'monthly' ? '最近 12 个月销售额' : '最近 5 年销售额'}>
                {reportRows.map((row) => (
                  <button
                    key={row.period}
                    type="button"
                    className={`finance-report-bar-row${row.period === currentPeriod ? ' is-current' : ''}`}
                    onClick={() => openPeriod(row)}
                    title={`查看 ${reportMode === 'monthly' ? row.period : `${row.period} 年`} 流水明细`}
                    aria-label={`查看 ${reportMode === 'monthly' ? row.period : `${row.period} 年`} 流水明细`}
                  >
                    <span className="finance-report-period">{reportLabel(row.period)}</span>
                    <div className="finance-report-bar-track">
                      <span
                        className="finance-report-bar-sales"
                        style={{ width: `${Math.max(row.salesCents > 0 ? 3 : 0, (row.salesCents / maxReportSales) * 100)}%` }}
                      />
                      <span
                        className="finance-report-bar-profit"
                        style={{ width: `${Math.max(row.profitCents > 0 ? 2 : 0, (Math.max(0, row.profitCents) / maxReportSales) * 100)}%` }}
                      />
                    </div>
                    <strong>{fmtMoney(row.sales)}</strong>
                    <span className={`finance-report-bar-profit-text${row.profitCents < 0 ? ' negative' : ''}`}>{fmtMoney(row.profit)}</span>
                  </button>
                ))}
              </div>
              <div className="table-wrap finance-report-table-wrap">
                <table className="data-table finance-report-table">
                  <thead>
                    <tr>
                      <th>期间</th>
                      <th className="num">订单</th>
                      <th className="num">销售额</th>
                      <th className="num">成本合计</th>
                      <th className="num">利润</th>
                      <th className="num">毛利率</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {[...reportRows].reverse().map((row) => (
                      <tr
                        key={row.period}
                        className={`row-clickable${row.period === currentPeriod ? ' is-current' : ''}`}
                        tabIndex={0}
                        title={`查看 ${reportMode === 'monthly' ? row.period : `${row.period} 年`} 流水明细`}
                        onClick={() => openPeriod(row)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            openPeriod(row);
                          }
                        }}
                      >
                        <td><strong>{reportMode === 'monthly' ? row.period : `${row.period} 年`}</strong></td>
                        <td className="num">{row.orders}</td>
                        <td className="num money">{fmtMoney(row.sales)}</td>
                        <td className="num money">{fmtMoney((row.purchaseCents + row.productionCents) / 100)}</td>
                        <td className={`num money ${row.profitCents < 0 ? 'negative' : ''}`}>{fmtMoney(row.profit)}</td>
                        <td className="num">{row.margin}%</td>
                        <td className="num"><Eye size={14} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </Card>

          <Card>
            <div className="finance-table-head">
              <div>
                <h2>按订单明细</h2>
                <p>
                  生成于 {fmtDateTime(data.generatedAt)} · 业务日 {data.businessDate} · 撤销 {totals.cancelledOrders} 张不计入合计
                </p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table finance-table">
                <thead>
                  <tr>
                    <th>订单号</th>
                    <th>客户 / 状态</th>
                    <th className="num">数量</th>
                    <th className="num">销售额</th>
                    <th className="num">采购成本</th>
                    <th className="num">生产成本</th>
                    <th className="num">预计利润</th>
                    <th className="num">毛利率</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((row) => (
                    <tr
                      key={row.id}
                      className="row-clickable"
                      onClick={() => navigate(`/admin/orders/${row.id}`)}
                    >
                      <td>
                        <span className="mono order-no">{row.orderNo}</span>
                      </td>
                      <td>
                        <span className="cell-sub">{row.customerName}</span>
                        <StatusPill status={row.status} label={row.statusLabel} tone={STATUS_TONE[row.status]} />
                      </td>
                      <td className="num">{row.quantity}</td>
                      <td className="num money">{fmtMoney(row.sales)}</td>
                      <td className="num money">{fmtMoney(row.purchaseCost)}</td>
                      <td className="num money">{fmtMoney(row.productionCost)}</td>
                      <td className={`num money ${Number(row.profit) < 0 ? 'negative' : ''}`}>{fmtMoney(row.profit)}</td>
                      <td className="num">{row.margin}%</td>
                      <td className="num">
                        <ArrowRight size={14} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <Modal
        open={Boolean(selectedPeriod)}
        onClose={() => setSelectedPeriod(null)}
        title={
          selectedPeriod
            ? `${selectedPeriod.row.period} ${selectedPeriod.mode === 'monthly' ? '月度' : '年度'}流水`
            : '流水明细'
        }
        subtitle={
          selectedPeriod
            ? `${selectedOrders.length} 张有效订单 · 已撤销/已删除订单不计入 · 按创建时间归属北京${selectedPeriod.mode === 'monthly' ? '月份' : '年份'}`
            : undefined
        }
        size="lg"
        footer={
          <Button variant="secondary" onClick={() => setSelectedPeriod(null)}>
            关闭
          </Button>
        }
      >
        {selectedPeriod ? (
          <>
            <div className="finance-period-kpis">
              <div>
                <span>销售额</span>
                <strong>{fmtMoney(selectedPeriod.row.sales)}</strong>
              </div>
              <div>
                <span>成本合计</span>
                <strong>{fmtMoney((selectedPeriod.row.purchaseCents + selectedPeriod.row.productionCents) / 100)}</strong>
              </div>
              <div>
                <span>利润</span>
                <strong className={selectedPeriod.row.profitCents < 0 ? 'negative' : ''}>
                  {fmtMoney(selectedPeriod.row.profit)}
                </strong>
              </div>
              <div>
                <span>毛利率</span>
                <strong>{selectedPeriod.row.margin}%</strong>
              </div>
            </div>

            {selectedOrders.length > 0 ? (
              <div className="table-wrap finance-period-table-wrap">
                <table className="data-table finance-period-table">
                  <thead>
                    <tr>
                      <th>订单号</th>
                      <th>客户 / 状态</th>
                      <th className="num">销售额</th>
                      <th className="num">采购成本</th>
                      <th className="num">生产成本</th>
                      <th className="num">利润</th>
                      <th className="num">毛利率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedOrders.map((order) => (
                      <tr
                        key={order.id}
                        className="row-clickable"
                        onClick={() => {
                          setSelectedPeriod(null);
                          navigate(`/admin/orders/${order.id}`);
                        }}
                      >
                        <td><span className="mono order-no">{order.orderNo}</span></td>
                        <td>
                          <span className="cell-sub">{order.customerName}</span>
                          <StatusPill status={order.status} label={order.statusLabel} tone={STATUS_TONE[order.status]} />
                        </td>
                        <td className="num money">{fmtMoney(order.sales)}</td>
                        <td className="num money">{fmtMoney(order.purchaseCost)}</td>
                        <td className="num money">{fmtMoney(order.productionCost)}</td>
                        <td className={`num money ${order.profitCents < 0 ? 'negative' : ''}`}>{fmtMoney(order.profit)}</td>
                        <td className="num">{order.margin}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title="该期间暂无有效订单"
                description="所选月份没有未撤销、未删除的订单，可切换显示范围查看其他月份。"
              />
            )}
          </>
        ) : null}
      </Modal>
    </div>
  );
}