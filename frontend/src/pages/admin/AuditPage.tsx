import { Fragment, useState } from 'react';
import { Archive, ChevronDown, ChevronRight, Download, ScrollText, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/hooks';
import type { AuditItem, Pagination } from '../../lib/types';
import { auditChanges, auditResultText, auditSummary } from '../../lib/audit-labels';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  TextInput,
  useToast
} from '../../components/ui';

const RESOURCE_OPTIONS = [
  ['', '全部资源'],
  ['ORDER', '订单'],
  ['PURCHASE_ORDER', '采购单'],
  ['ARRIVAL', '到货'],
  ['PRODUCTION_ORDER', '生产任务'],
  ['QC_RECORD', '质检'],
  ['PACKING', '包装'],
  ['SHIPMENT', '发货'],
  ['PART_INVENTORY', '配件库存'],
  ['PRODUCT_INVENTORY', '成品库存'],
  ['ATTACHMENT', '附件'],
  ['USER', '员工账号'],
  ['SESSION', '会话']
] as const;

function defaultArchiveMonth(): string {
  const now = new Date(Date.now() - 8 * 60 * 60 * 1000);
  const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function AuditPage() {
  useDocumentTitle('审计日志');
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [resourceType, setResourceType] = useState('');
  const [result, setResult] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const toast = useToast();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveMonth, setArchiveMonth] = useState(defaultArchiveMonth);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const queryString = (extra: Record<string, string> = {}) => {
    const params = new URLSearchParams(extra);
    if (keyword) params.set('keyword', keyword);
    if (resourceType) params.set('resourceType', resourceType);
    if (result) params.set('result', result);
    return params.toString();
  };

  const retention = useAsync<{ retentionDays: number; total: number; expired: number }>(
    () => api.get('/audit-logs/retention'),
    []
  );

  const exportLogs = async (format: 'csv' | 'xlsx') => {
    try {
      const { blob, filename } = await api.download(`/audit-logs/export?${queryString({ format })}`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('已导出审计日志', format === 'csv' ? 'CSV（含 UTF-8 BOM）' : 'XLSX 工作簿');
    } catch (reason) {
      toast.error('导出失败', errorMessage(reason));
    }
  };

  const cleanupExpired = async () => {
    const days = retention.data?.retentionDays ?? 180;
    const expired = retention.data?.expired ?? 0;
    if (!window.confirm(`将删除 ${days} 天前的 ${expired} 条审计记录，且清理动作本身会留一条审计。确认继续？`)) return;
    try {
      const response = await api.post<{ deleted: number }>('/audit-logs/cleanup', { olderThanDays: days });
      toast.success('清理完成', `删除 ${response.deleted} 条过期记录`);
      retention.reload();
      audit.reload();
    } catch (reason) {
      toast.error('清理失败', errorMessage(reason));
    }
  };

  const archiveLogs = async () => {
    setArchiveError(null);
    if (!archiveMonth) return setArchiveError('请选择要归档的月份');
    setArchiveBusy(true);
    try {
      const result = await api.post<{ month: string; count: number; xlsxPath: string }>('/audit-logs/archive', {
        month: archiveMonth
      });
      toast.success('审计日志已归档', `${result.month} · ${result.count} 条 → ${result.xlsxPath}`);
      setArchiveOpen(false);
    } catch (reason) {
      setArchiveError(errorMessage(reason));
    } finally {
      setArchiveBusy(false);
    }
  };

  const audit = useAsync<{ items: AuditItem[]; pagination: Pagination }>(
    () =>
      api.get(
        `/audit-logs?page=${page}&pageSize=30${keyword ? `&keyword=${encodeURIComponent(keyword)}` : ''}${
          resourceType ? `&resourceType=${resourceType}` : ''
        }${result ? `&result=${result}` : ''}`
      ),
    [page, keyword, resourceType, result]
  );

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow="AUDIT TRAIL"
        title="审计日志"
        description="以自然语言记录谁在什么时候做了什么、对象是谁、结果如何。只追加，不提供修改或删除入口。"
        actions={
          <div className="page-head-actions">
            <Button variant="secondary" size="sm" icon={<Download size={15} />} onClick={() => void exportLogs('csv')}>
              导出 CSV
            </Button>
            <Button variant="secondary" size="sm" icon={<Download size={15} />} onClick={() => void exportLogs('xlsx')}>
              导出 XLSX
            </Button>
            {(retention.data?.expired ?? 0) > 0 ? (
              <Button variant="ghost" size="sm" icon={<Trash2 size={15} />} onClick={() => void cleanupExpired()}>
                清理过期
              </Button>
            ) : null}
            <Button variant="secondary" size="sm" icon={<Archive size={15} />} onClick={() => setArchiveOpen(true)}>
              归档日志
            </Button>
            <span className="hint-chip">
              <ShieldCheck size={14} /> 只追加 · 保留 {retention.data?.retentionDays ?? 180} 天
            </span>
          </div>
        }
      />

      <section className="filter-bar">
        <div className="filter-search">
          <Search size={16} />
          <TextInput
            value={keywordInput}
            onChange={(event) => setKeywordInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                setKeyword(keywordInput.trim());
                setPage(1);
              }
            }}
            placeholder="搜索操作、操作者或资源 ID"
          />
        </div>
        <Select
          value={resourceType}
          onChange={(event) => {
            setResourceType(event.target.value);
            setPage(1);
          }}
          className="filter-native"
          aria-label="按资源筛选"
        >
          {RESOURCE_OPTIONS.map(([value, label]) => (
            <option key={value || 'all'} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select
          value={result}
          onChange={(event) => {
            setResult(event.target.value);
            setPage(1);
          }}
          className="filter-native"
          aria-label="按结果筛选"
        >
          <option value="">全部结果</option>
          <option value="SUCCESS">成功</option>
          <option value="FAILURE">失败</option>
        </Select>
        <Button variant="dark" size="sm" onClick={() => { setKeyword(keywordInput.trim()); setPage(1); }}>
          查询
        </Button>
      </section>

      {audit.loading && !audit.data ? (
        <LoadingState rows={7} />
      ) : audit.error && !audit.data ? (
        <ErrorState error={audit.error} onRetry={audit.reload} />
      ) : (audit.data?.items.length ?? 0) === 0 ? (
        <EmptyState title="没有匹配的审计记录" description="关键业务操作发生后会自动写入审计。" icon={<ScrollText size={26} />} />
      ) : (
        <>
          <div className="table-wrap card-table">
            <table className="data-table audit-table">
              <thead>
                <tr>
                  <th />
                  <th>时间</th>
                  <th>操作者</th>
                  <th>做了什么</th>
                  <th>结果</th>
                  <th>请求 ID</th>
                </tr>
              </thead>
              <tbody>
                {audit.data!.items.map((item) => (
                  <Fragment key={item.id}>
                    <tr className="audit-row">
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => setExpanded(expanded === item.id ? null : item.id)}
                          aria-label="展开前后变化"
                        >
                          {expanded === item.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                      </td>
                      <td className="muted">{fmtDateTime(item.createdAt)}</td>
                      <td>{item.actorName}</td>
                      <td>
                        <span className="audit-action">{auditSummary(item)}</span>
                        {item.result !== 'SUCCESS' ? <span className="cell-sub">未完成</span> : null}
                      </td>
                      <td>
                        <span className={item.result === 'SUCCESS' ? 'result-ok' : 'result-fail'}>
                          {auditResultText(item)}
                        </span>
                      </td>
                      <td className="mono muted request-id">{item.requestId.slice(0, 8)}</td>
                    </tr>
                    {expanded === item.id ? (
                      <tr className="audit-detail-row">
                        <td colSpan={6}>
                          <div className="audit-detail audit-detail-readable">
                            {auditChanges(item).length > 0 ? (
                              <ul className="audit-change-list">
                                {auditChanges(item).map((change) => (
                                  <li key={change.key}>
                                    <span className="audit-change-label">{change.label}</span>
                                    {change.kind === 'added' ? (
                                      <span className="audit-change-to">{change.after}</span>
                                    ) : change.kind === 'removed' ? (
                                      <span className="audit-change-from">{change.before}</span>
                                    ) : (
                                      <>
                                        <span className="audit-change-from">{change.before}</span>
                                        <span className="audit-change-arrow">→</span>
                                        <span className="audit-change-to">{change.after}</span>
                                      </>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="audit-detail-empty">
                                {item.detail || '本次操作没有字段变更，记录用于留痕。'}
                              </p>
                            )}
                            {item.detail && auditChanges(item).length > 0 ? (
                              <p className="audit-detail-note-line">说明：{item.detail}</p>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {audit.data!.pagination.totalPages > 1 ? (
            <div className="pagination">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                上一页
              </Button>
              <span>
                第 {audit.data!.pagination.page} / {audit.data!.pagination.totalPages} 页 · 共 {audit.data!.pagination.total} 条
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= audit.data!.pagination.totalPages}
                onClick={() => setPage((value) => value + 1)}
              >
                下一页
              </Button>
            </div>
          ) : null}
        </>
      )}
      <p className="page-footnote">审计中的密码、令牌、Cookie、salt/hash 等字段已在写入前脱敏；页面只读。</p>

      <Modal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="归档审计日志"
        subtitle="按月份导出 CSV 与 Excel，写入「系统设置」中配置的归档目录；归档不会删除或修改日志。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setArchiveOpen(false)}>
              取消
            </Button>
            <Button loading={archiveBusy} onClick={() => void archiveLogs()}>
              确认归档
            </Button>
          </>
        }
      >
        <div className="stack">
          <Field label="归档月份" hint="默认上个月；可重复归档同一月份，文件会被覆盖更新。">
            <TextInput type="month" value={archiveMonth} onChange={(event) => setArchiveMonth(event.target.value)} />
          </Field>
          {archiveError ? <p className="field-error">{archiveError}</p> : null}
          <p className="muted-note">
            输出文件：<code>
              {'{月份}-审计日志.xlsx'}
            </code>{' '}
            与{' '}
            <code>
              {'{月份}-审计日志.csv'}
            </code>
            ，可在系统设置页查看当前归档目录。
          </p>
        </div>
      </Modal>
    </div>
  );
}
