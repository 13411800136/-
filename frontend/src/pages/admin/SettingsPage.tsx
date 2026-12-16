import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  FolderCog,
  FolderOpen,
  HardDrive,
  Moon,
  Palette,
  RefreshCw,
  ShieldAlert,
  Sun,
  Timer,
  Upload
} from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { STYLE_PRESETS, useTheme, type ThemeMode } from '../../app/ThemeContext';
import { fmtDateTime } from '../../lib/format';
import { useAsync, useDocumentTitle, useIntentKey } from '../../lib/hooks';
import {
  Alert,
  Button,
  Card,
  ErrorState,
  Field,
  LoadingState,
  PageHeader,
  SectionTitle,
  Select,
  useToast
} from '../../components/ui';
import '../../styles/settings.css';

interface ArchiveFile {
  name: string;
  size: number;
  updatedAt: string;
}

interface StorageInfo {
  databasePath: string;
  uploadDir: string;
  archiveDir: string;
  backupDir: string;
  publicDir: string;
  migrationsDir: string;
  archiveDirSource: 'setting' | 'env';
  archiveDirWritable: boolean;
  archiveFiles: ArchiveFile[];
}

const PATH_ITEMS: Array<{ key: keyof Pick<StorageInfo, 'databasePath' | 'uploadDir' | 'backupDir' | 'publicDir' | 'migrationsDir'>; label: string; note: string; icon: typeof Database }> = [
  { key: 'databasePath', label: '业务数据库', note: 'SQLite 单文件，订单、客户、库存、审计都在这里', icon: Database },
  { key: 'uploadDir', label: '附件目录', note: '订单 PDF / 图片等上传文件', icon: Upload },
  { key: 'backupDir', label: '备份目录', note: '备份脚本的运行输出位置', icon: ShieldAlert },
  { key: 'publicDir', label: '前端构建产物', note: '由后端静态托管，发布时替换', icon: HardDrive },
  { key: 'migrationsDir', label: '数据库迁移', note: '启动时按文件名顺序执行，只增不改', icon: FolderCog }
];

function fmtSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

const MODE_OPTIONS: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
  { id: 'auto', label: '自动', icon: Timer },
  { id: 'light', label: '白天', icon: Sun },
  { id: 'dark', label: '夜间', icon: Moon }
];

export function SettingsPage() {
  useDocumentTitle('系统设置');
  const { mode, setMode, style, setStyle } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();
  const storage = useAsync<StorageInfo>(() => api.get('/settings/storage'), []);
  const [archiveDir, setArchiveDir] = useState('');
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [storageOpen, setStorageOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { key, renew } = useIntentKey('settings-storage-');

  useEffect(() => {
    if (storage.data) setArchiveDir(storage.data.archiveDir);
  }, [storage.data]);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success('已复制路径', value);
    } catch {
      toast.error('复制失败', '浏览器未授权剪贴板，请手动选择路径复制。');
    }
  };

  const exportReport = async (report: string, label: string, format: 'xlsx' | 'docx' | 'pdf') => {
    try {
      const { blob, filename } = await api.download(`/exports/${report}?format=${format}`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('已生成报表', `${label} · ${format.toUpperCase()}`);
    } catch (reason) {
      toast.error('导出失败', errorMessage(reason));
    }
  };

  const [importEntity, setImportEntity] = useState<'customers' | 'suppliers' | 'parts'>('customers');
  const [importPreview, setImportPreview] = useState<{
    label: string;
    total: number;
    validCount: number;
    invalidCount: number;
    rows: Array<{ rowNumber: number; values: Record<string, string>; errors: string[] }>;
  } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const { key: importKey, renew: renewImportKey } = useIntentKey('master-import-');

  const downloadTemplate = async () => {
    try {
      const { blob, filename } = await api.download(`/imports/template/${importEntity}`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      toast.error('模板下载失败', errorMessage(reason));
    }
  };

  const previewImport = async (file: File) => {
    setImportError(null);
    setImportBusy(true);
    try {
      const result = await api.upload<typeof importPreview>(`/imports/preview/${importEntity}`, file);
      setImportPreview(result);
      if (result && result.invalidCount > 0) {
        toast.error('存在不合法的行', `共 ${result.invalidCount} 行需要修正后再导入`);
      } else if (result) {
        toast.success('校验通过', `共 ${result.validCount} 行，可确认导入`);
      }
    } catch (reason) {
      setImportError(errorMessage(reason));
      setImportPreview(null);
    } finally {
      setImportBusy(false);
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const confirmImport = async () => {
    if (!importPreview || importPreview.invalidCount > 0) return;
    setImportBusy(true);
    setImportError(null);
    try {
      const result = await api.post<{ created: number; label: string }>(
        `/imports/${importEntity}/confirm`,
        { rows: importPreview.rows.map((row) => ({ values: row.values })) },
        importKey
      );
      toast.success('导入完成', `已写入 ${result.created} 条${result.label}`);
      setImportPreview(null);
      renewImportKey();
    } catch (reason) {
      setImportError(errorMessage(reason));
    } finally {
      setImportBusy(false);
    }
  };

  const save = async () => {
    setError(null);
    if (!archiveDir.trim()) return setError('归档目录不能为空');
    setSaving(true);
    try {
      const next = await api.patch<StorageInfo>('/settings/storage', { archiveDir: archiveDir.trim() }, key);
      storage.setData?.(next);
      renew();
      toast.success('归档目录已更新', next.archiveDir);
      storage.reload();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  };

  if (storage.loading && !storage.data) {
    return (
      <div className="stack-lg">
        <LoadingState rows={5} />
      </div>
    );
  }
  if (storage.error && !storage.data) {
    return <ErrorState error={storage.error} onRetry={storage.reload} />;
  }
  const data = storage.data;
  if (!data) return null;

  return (
    <div className="stack-lg settings-page">
      <PageHeader
        title="系统设置"
        description="设置界面风格与明暗模式，查看所有数据存放路径，并切换已完成订单的月度归档目录。外观设置只保存在本机，路径修改后立即生效。"
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={() => void storage.reload()}>
            刷新
          </Button>
        }
      />

      <Card className="settings-appearance-card">
        <SectionTitle
          title="界面外观"
          hint="选择界面风格与明暗模式；设置只保存在当前浏览器，不影响其他账号。"
          action={
            <span className="hint-chip">
              <Palette size={14} /> 本机外观
            </span>
          }
        />
        <div className="settings-style-grid style-grid">
          {STYLE_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`style-card${item.id === style ? ' is-active' : ''}`}
              onClick={() => setStyle(item.id)}
              aria-pressed={item.id === style}
            >
              <span className="style-swatches">
                {item.swatches.map((color) => (
                  <i key={color} style={{ background: color }} />
                ))}
              </span>
              <span className="style-copy">
                <strong>{item.label}</strong>
                <small>{item.note}</small>
              </span>
              {item.id === style ? <Check size={14} className="style-check" /> : null}
            </button>
          ))}
        </div>
        <div className="settings-mode-row">
          <div className="settings-mode-copy">
            <strong>明暗模式</strong>
            <small>自动模式按北京时间 06:00–18:00 切换；现场建议暖纸或工位线框浅色，夜班使用夜间。</small>
          </div>
          <div className="appearance-modes settings-modes">
            {MODE_OPTIONS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={mode === item.id ? 'is-active' : ''}
                  onClick={() => setMode(item.id)}
                >
                  <Icon size={14} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      <Card>
        <button
          type="button"
          className="section-title storage-section-head"
          aria-expanded={storageOpen}
          onClick={() => setStorageOpen((value) => !value)}
        >
          <span className="storage-section-copy">
            <h2>数据位置</h2>
            <p>由启动配置与项目根目录决定；生产环境建议指向仓库外的持久化磁盘。</p>
          </span>
          <span className="storage-section-toggle">
            {storageOpen ? '收起' : '展开'}
            <ChevronDown size={16} className="storage-path-chevron" aria-hidden="true" />
          </span>
        </button>
        {storageOpen ? (
        <div className="storage-path-list">
          {PATH_ITEMS.map((item) => {
            const Icon = item.icon;
            const value = data[item.key];
            const expanded = openPath === item.key;
            return (
              <div key={item.key} className={`storage-path-row${expanded ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className="storage-path-head"
                  aria-expanded={expanded}
                  onClick={() => setOpenPath(expanded ? null : item.key)}
                >
                  <span className="storage-path-icon">
                    <Icon size={16} />
                  </span>
                  <span className="storage-path-copy">
                    <strong>{item.label}</strong>
                    <small>{item.note}</small>
                  </span>
                  <ChevronDown size={16} className="storage-path-chevron" aria-hidden="true" />
                </button>
                {expanded ? (
                  <div className="storage-path-detail">
                    <code title={value}>{value}</code>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => void copy(value)}
                      aria-label={`复制${item.label}路径`}
                      title="复制路径"
                    >
                      <Copy size={14} />
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        ) : null}
      </Card>

      <Card>
        <SectionTitle
          title="归档目录"
          hint="完成订单按月归档时，Excel / CSV 会写入该目录。可以改到任意可写文件夹，切换后立即生效。"
          action={
            <span className={`storage-source${data.archiveDirSource === 'setting' ? ' is-custom' : ''}`}>
              {data.archiveDirSource === 'setting' ? '已自定义' : '来自环境配置'}
            </span>
          }
        />
        <div className="archive-editor">
          <Field label="当前归档目录" hint="绝对路径或相对项目根目录的路径，例如 D:\\factory-archives 或 archives/2026。">
            <div className="archive-input-row">
              <span className="archive-input-icon">
                <FolderOpen size={15} />
              </span>
              <input value={archiveDir} onChange={(event) => setArchiveDir(event.target.value)} spellCheck={false} />
              <Button loading={saving} onClick={() => void save()} icon={<FolderCog size={15} />}>
                保存并切换
              </Button>
            </div>
          </Field>
          <div className={`archive-status${data.archiveDirWritable ? ' is-ok' : ' is-bad'}`}>
            <CheckCircle2 size={15} />
            {data.archiveDirWritable ? '目录可写，归档任务会写入这里' : '目录不可写，请检查磁盘或权限后再保存'}
          </div>
          {error ? <p className="field-error">{error}</p> : null}
          <div className="archive-actions">
            <Button variant="secondary" icon={<Archive size={15} />} onClick={() => navigate('/admin/orders?archive=1')}>
              前往订单归档
            </Button>
            <span className="muted-note">归档文件不会随数据库备份自动复制；如需异地保存，请同步该目录。</span>
          </div>
        </div>
      </Card>

      <Card>
        <SectionTitle title="归档文件" hint={`当前目录共 ${data.archiveFiles.length} 个文件，最多显示 100 个。`} />
        {data.archiveFiles.length === 0 ? (
          <p className="muted-note">目录暂时为空，归档一个月份后会生成文件。</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>文件名</th>
                  <th>大小</th>
                  <th>更新时间</th>
                </tr>
              </thead>
              <tbody>
                {data.archiveFiles.map((file) => (
                  <tr key={file.name}>
                    <td>
                      <code className="archive-file-name">{file.name}</code>
                    </td>
                    <td className="num">{fmtSize(file.size)}</td>
                    <td>{fmtDateTime(file.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle title="运维提示" hint="以下操作仍然通过命令行执行，避免在浏览器里误删数据。" />
        <ul className="settings-tips">
          <li>数据库、附件和归档目录都应当放在仓库之外，或在部署时挂载到持久化磁盘。</li>
          <li>备份：<code>npm run backup</code>；恢复：<code>npm run restore -- &lt;备份目录&gt;</code>。</li>
          <li>归档目录切换只影响之后生成的归档文件，旧文件仍留在原目录。</li>
          <li>修改数据库路径需要改 <code>.env</code> 并重启服务；本页暂不支持在线迁移数据库。</li>
          <li>当前数据库为单文件 SQLite；完整路径见上方「业务数据库」。</li>
        </ul>
      </Card>

      <Card>
        <SectionTitle
          title="报表导出"
          hint="采购 / 生产 / 质检 / 发货四张报表，支持 xlsx、docx、pdf；导出动作会写入审计。"
        />
        <div className="stack">
          {[
            ['purchases', '采购报表'],
            ['production', '生产报表'],
            ['qc', '质检报表'],
            ['shipments', '发货报表']
          ].map(([key, label]) => (
            <div key={key} className="settings-export-row">
              <strong>{label}</strong>
              <div className="header-actions">
                {(['xlsx', 'docx', 'pdf'] as const).map((format) => (
                  <Button
                    key={format}
                    size="sm"
                    variant="secondary"
                    onClick={() => void exportReport(key, label, format)}
                  >
                    {format.toUpperCase()}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle
          title="批量导入"
          hint="下载模板 → 填写 → 上传预览 → 确认导入；校验不通过的行不会写入，整批要么全成功要么全失败。"
        />
        <div className="stack">
          <div className="filter-bar">
            <Select
              value={importEntity}
              onChange={(event) => {
                setImportEntity(event.target.value as 'customers' | 'suppliers' | 'parts');
                setImportPreview(null);
                setImportError(null);
              }}
              aria-label="选择导入对象"
            >
              <option value="customers">客户</option>
              <option value="suppliers">供应商</option>
              <option value="parts">配件</option>
            </Select>
            <Button variant="secondary" size="sm" onClick={() => void downloadTemplate()}>
              下载模板
            </Button>
            <Button
              size="sm"
              loading={importBusy}
              onClick={() => importInputRef.current?.click()}
            >
              选择 xlsx 预览
            </Button>
            <input
              ref={importInputRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void previewImport(file);
              }}
            />
            {importPreview ? (
              <Button
                size="sm"
                variant="dark"
                loading={importBusy}
                disabled={importPreview.invalidCount > 0}
                onClick={() => void confirmImport()}
              >
                确认导入 {importPreview.validCount} 行
              </Button>
            ) : null}
          </div>
          {importError ? <Alert tone="danger">{importError}</Alert> : null}
          {importPreview ? (
            <>
              <p className="muted-note">
                {importPreview.label}：共 {importPreview.total} 行，通过 {importPreview.validCount} 行，
                不通过 {importPreview.invalidCount} 行。
              </p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>行号</th>
                      <th>编码</th>
                      <th>名称</th>
                      <th>状态</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importPreview.rows.map((row) => (
                      <tr key={row.rowNumber}>
                        <td className="num">{row.rowNumber}</td>
                        <td>{row.values.code}</td>
                        <td>{row.values.name}</td>
                        <td>
                          {row.errors.length === 0 ? (
                            <span className="soft-badge soft-badge-ok">通过</span>
                          ) : (
                            <span className="soft-badge soft-badge-warn">不通过</span>
                          )}
                        </td>
                        <td className={row.errors.length ? 'negative' : ''}>{row.errors.join('；') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="muted-note">尚未选择文件。模板中的“示例”行请删除或替换为真实数据。</p>
          )}
        </div>
      </Card>
    </div>
  );
}
