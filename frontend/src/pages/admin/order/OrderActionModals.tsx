import { useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2, Factory, RotateCw, ShieldCheck, Trash2 } from 'lucide-react';
import { api, errorMessage, isUnknownResult } from '../../../lib/api';
import { confirmWorkflow } from '../../../lib/confirm';
import { fmtDateTime, fmtMoney, today } from '../../../lib/format';
import { useIntentKey } from '../../../lib/hooks';
import type { OrderDetail } from '../../../lib/types';
import {
  Alert,
  Button,
  Field,
  Modal,
  Select,
  TextArea,
  TextInput,
  useToast
} from '../../../components/ui';

export interface SupplierOption {
  id: string;
  name: string;
  active: boolean;
}

export interface PartOption {
  partId: string;
  code: string;
  name: string;
  spec: string;
  active: boolean;
  lastPurchasePriceCents: number | null;
  /** F（R02）默认供应商与参考价 */
  defaultSupplier?: { id: string; name: string; unitPriceCents: number } | null;
}

export interface DepartmentOption {
  id: string;
  name: string;
  category: string;
  active: boolean;
}

export interface EmployeeOption {
  id: string;
  username: string;
  displayName: string;
  role: string;
  departmentId: string | null;
  active: boolean;
}

function UnknownAlert({ retry, submitting }: { retry: () => void; submitting: boolean }) {
  return (
    <Alert tone="warning" title="提交结果未知">
      网络中断或服务未确认写入。不要修改内容另开一笔，请用原幂等键重试。
      <div className="alert-inline-action">
        <Button size="sm" variant="dark" loading={submitting} onClick={retry}>
          重试原请求
        </Button>
      </div>
    </Alert>
  );
}

function useActionState(onDone: () => void) {
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (request: () => Promise<unknown>, successTitle: string, successMessage?: string) => {
    setSubmitting(true);
    setUnknown(false);
    setError(null);
    try {
      await request();
      toast.success(successTitle, successMessage);
      onDone();
    } catch (reason) {
      if (isUnknownResult(reason)) setUnknown(true);
      else setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  };

  return { submitting, unknown, error, run };
}

export function PurchaseModal({
  orderId,
  item,
  suppliers,
  parts,
  onClose,
  onDone
}: {
  orderId: string;
  item: OrderDetail['items'][number];
  suppliers: SupplierOption[];
  parts: PartOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { key } = useIntentKey('purchase-');
  const initialPart = parts.find((part) => part.active);
  const defaultPartPrice = (part?: PartOption) => {
    // 默认供应商的参考价优先，其次才是历史采购价
    const preferred = part?.defaultSupplier?.unitPriceCents;
    if (typeof preferred === 'number' && preferred > 0) return (preferred / 100).toFixed(2);
    return part?.lastPurchasePriceCents === null || part?.lastPurchasePriceCents === undefined
      ? ''
      : (part.lastPurchasePriceCents / 100).toFixed(2);
  };
  const [supplierId, setSupplierId] = useState(suppliers.find((supplier) => supplier.active)?.id ?? '');
  const [supplierName, setSupplierName] = useState('');
  const [partId, setPartId] = useState(initialPart?.partId ?? '');
  const [partName, setPartName] = useState('');
  const [partSpec, setPartSpec] = useState('');
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [unitPrice, setUnitPrice] = useState(defaultPartPrice(initialPart));
  const [fieldError, setFieldError] = useState<string | null>(null);
  const action = useActionState(onDone);
  const total = useMemo(() => {
    const qty = Number(quantity);
    const price = Number(unitPrice);
    return Number.isFinite(qty) && Number.isFinite(price) ? fmtMoney((qty * price).toFixed(2)) : '—';
  }, [quantity, unitPrice]);

  const submit = async () => {
    const selectedPart = parts.find((part) => part.partId === partId);
    const effectivePrice = unitPrice.trim() || defaultPartPrice(selectedPart) || '0.00';
    if (!(await confirmWorkflow({ title: '确认执行该流程操作？', message: '该操作会推进订单状态并写入时间线与审计记录，提交后不能直接撤销。' }))) return;
    if (!supplierId && !supplierName.trim()) return setFieldError('请选择供应商，或填写新供应商名称');
    if (!partId && !partName.trim()) return setFieldError('请选择采购配件，或填写新采购配件名称');
    if (!/^\d+$/.test(quantity) || Number(quantity) <= 0) return setFieldError('采购数量必须是正整数');
    if (!/^\d+(\.\d{1,2})?$/.test(effectivePrice)) return setFieldError('采购单价格式不合法');
    setUnitPrice(effectivePrice);
    void action.run(
      () =>
        api.post(
          `/orders/${orderId}/purchase-orders`,
          {
            ...(supplierId && supplierId !== '__new__'
              ? { supplierId }
              : { supplierName: supplierName.trim() }),
            item: {
              ...(partId && partId !== '__new__'
                ? { partId }
                : { partName: partName.trim(), spec: partSpec.trim() }),
              quantity: Number(quantity),
              unitPrice: effectivePrice
            }
          },
          key
        ),
      '采购单已建立',
      '订单进入采购中，等待物流登记到货'
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="建立采购单"
      subtitle="最低实现：一订单一张采购单、单配件；采购数量可与订单数量不同。"
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button loading={action.submitting} onClick={submit}>
            保存采购单
          </Button>
        </>
      }
    >
      <div className="stack">
        {action.unknown ? <UnknownAlert retry={submit} submitting={action.submitting} /> : null}
        {action.error ? <Alert tone="danger">{action.error}</Alert> : null}
        {fieldError ? <Alert tone="danger">{fieldError}</Alert> : null}
        <div className="form-grid">
          <Field label="供应商" required>
            <Select value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
              <option value="">请选择供应商</option>
              {suppliers
                .filter((supplier) => supplier.active)
                .map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              <option value="__new__">＋ 新供应商（手动输入名称）</option>
            </Select>
            {supplierId === '__new__' ? (
              <div className="inline-create">
                <TextInput
                  value={supplierName}
                  onChange={(event) => setSupplierName(event.target.value)}
                  placeholder="输入新供应商名称"
                  maxLength={80}
                />
                <small>保存后自动建档，编码自动生成。</small>
              </div>
            ) : null}
          </Field>
          <Field label="采购配件" required>
            <Select
              value={partId}
              onChange={(event) => {
                const nextPartId = event.target.value;
                setPartId(nextPartId);
                const nextPart = parts.find((part) => part.partId === nextPartId);
                setUnitPrice(defaultPartPrice(nextPart));
                // 选中配件后自动带出默认供应商，仍可手动改选
                if (nextPart?.defaultSupplier) setSupplierId(nextPart.defaultSupplier.id);
              }}
            >
              <option value="">请选择配件</option>
              {parts
                .filter((part) => part.active)
                .map((part) => (
                  <option key={part.partId} value={part.partId}>
                    {part.code} · {part.name}
                    {part.spec ? ` / ${part.spec}` : ''}
                  </option>
                ))}
              <option value="__new__">＋ 新采购配件（手动输入名称）</option>
            </Select>
            {partId === '__new__' ? (
              <div className="inline-create">
                <TextInput
                  value={partName}
                  onChange={(event) => setPartName(event.target.value)}
                  placeholder="输入新采购配件名称"
                  maxLength={80}
                />
                <TextInput
                  value={partSpec}
                  onChange={(event) => setPartSpec(event.target.value)}
                  placeholder="规格（可选）"
                  maxLength={120}
                />
                <small>保存后自动建档，采购单据保存名称与规格快照。</small>
              </div>
            ) : null}
          </Field>
          <Field label="采购数量" required hint={`订单应交 ${item.quantity} 件；采购量按本单物料计划填写`}>
            <TextInput value={quantity} inputMode="numeric" onChange={(event) => setQuantity(event.target.value)} />
          </Field>
          <Field label="采购单价（元）" hint="未填写时默认取该配件最近采购价；无历史价按 0.00 计；创建后快照不再变化">
            <TextInput value={unitPrice} inputMode="decimal" onChange={(event) => setUnitPrice(event.target.value)} placeholder="留空使用默认价" />
          </Field>
        </div>
        <div className="quote-inline">
          <span>采购金额试算</span>
          <strong>{total}</strong>
        </div>
      </div>
    </Modal>
  );
}

export function ProductionModal({
  orderId,
  item,
  departments,
  employees,
  remainingToAssign,
  orderDueDate,
  onClose,
  onDone
}: {
  orderId: string;
  item: OrderDetail['items'][number];
  departments: DepartmentOption[];
  employees: EmployeeOption[];
  remainingToAssign: number;
  orderDueDate: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const productionDepartments = departments.filter((department) => department.active && department.category === 'PRODUCTION');
  const [departmentId, setDepartmentId] = useState(productionDepartments[0]?.id ?? '');
  const [assigneeId, setAssigneeId] = useState('');
  const [processName, setProcessName] = useState('精加工与装配');
  const [quantity, setQuantity] = useState(String(remainingToAssign));
  const [unitPrice, setUnitPrice] = useState('');
  const [dueDate, setDueDate] = useState(orderDueDate >= today() ? orderDueDate : today());
  const [priceVisible, setPriceVisible] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const { key } = useIntentKey('production-');
  const action = useActionState(onDone);
  const assignees = employees.filter(
    (employee) => employee.active && employee.role === 'PRODUCTION' && employee.departmentId === departmentId
  );
  const exhausted = remainingToAssign <= 0;
  const departmentHasStaff = employees.some(
    (employee) => employee.active && employee.role === 'PRODUCTION' && employee.departmentId === departmentId
  );

  if (exhausted) {
    return (
      <Modal
        open
        onClose={onClose}
        title="下发生产任务"
        footer={
          <Button variant="ghost" onClick={onClose}>
            知道了
          </Button>
        }
      >
        <div className="stack">
          <Alert tone="warning" title="该订单生产任务已全部下发">
            本单共 {item.quantity} 件，已全部拆分为生产任务，剩余可分配 0 件，因此不能继续新增。
            如果质检判定返工或报废，系统会按不合格数量自动释放补产额度，届时可再次下发补产任务。
          </Alert>
          <div className="task-banner">
            <Factory size={18} />
            <div>
              <strong>{item.productName}</strong>
              <span>
                订单数量 {item.quantity} 件 · 交期 {orderDueDate}
              </span>
            </div>
          </div>
        </div>
      </Modal>
    );
  }

  const submit = async () => {
    if (!(await confirmWorkflow({ title: '确认执行该流程操作？', message: '该操作会推进订单状态并写入时间线与审计记录，提交后不能直接撤销。' }))) return;
    if (!departmentId) return setFieldError('请选择生产部门');
    if (!processName.trim()) return setFieldError('请填写工艺名称');
    if (!/^\d+$/.test(quantity) || Number(quantity) <= 0) return setFieldError('生产数量必须是正整数');
    if (Number(quantity) > remainingToAssign) return setFieldError(`本次最多可分配 ${remainingToAssign} 件`);
    if (!/^\d+(\.\d{1,2})?$/.test(unitPrice)) return setFieldError('工艺单价格式不合法');
    void action.run(
      () =>
        api.post(
          `/orders/${orderId}/production-orders`,
          {
            orderItemId: item.id,
            departmentId,
            assigneeId: assigneeId || null,
            processName: processName.trim(),
            quantity: Number(quantity),
            unitPrice,
            dueDate,
            priceVisible
          },
          key
        ),
      '生产任务已下发',
      '订单进入生产中，现场人员可提交反馈'
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="下发生产任务"
      subtitle="可按部门拆分多个任务并行生产；本次数量不能超过订单剩余可分配量。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button loading={action.submitting} onClick={submit}>
            下发任务
          </Button>
        </>
      }
    >
      <div className="stack">
        {action.unknown ? <UnknownAlert retry={submit} submitting={action.submitting} /> : null}
        {action.error ? <Alert tone="danger">{action.error}</Alert> : null}
        {fieldError ? <Alert tone="danger">{fieldError}</Alert> : null}
        {!departmentHasStaff ? (
          <Alert tone="warning" title="该部门暂无启用中的生产员工">
            任务下发后现场无人可提交生产反馈。请先在「基础数据 → 员工账号」把员工绑定到该部门，或下发后由管理员在订单详情中代报生产完成。
          </Alert>
        ) : null}
        <div className="task-banner">
          <Factory size={18} />
          <div>
            <strong>{item.productName}</strong>
            <span>
              订单数量 {item.quantity} 件 · 交期 {orderDueDate}
            </span>
          </div>
        </div>
        <div className="form-grid">
          <Field label="生产部门" required>
            <Select
              value={departmentId}
              onChange={(event) => {
                setDepartmentId(event.target.value);
                setAssigneeId('');
              }}
            >
              <option value="">请选择生产部门</option>
              {productionDepartments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="指定人员（可选）" hint="只能选择该部门启用中的生产人员">
            <Select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
              <option value="">不指定具体人员</option>
              {assignees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.displayName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="工艺名称" required>
            <TextInput value={processName} onChange={(event) => setProcessName(event.target.value)} maxLength={50} />
          </Field>
          <Field label="生产数量" required hint={`订单剩余可分配 ${remainingToAssign} 件`}>
            <TextInput value={quantity} inputMode="numeric" onChange={(event) => setQuantity(event.target.value)} />
          </Field>
          <Field label="工艺单价（元）" required hint="仅计入有效完成量成本">
            <TextInput value={unitPrice} inputMode="decimal" onChange={(event) => setUnitPrice(event.target.value)} placeholder="1.20" />
          </Field>
          <Field label="生产交期" required>
            <TextInput type="date" min={today()} value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </Field>
        </div>
        <label className="checkbox-row">
          <input type="checkbox" checked={priceVisible} onChange={(event) => setPriceVisible(event.target.checked)} />
          <span>
            允许生产端查看该任务工艺单价
            <small>关闭时现场只能看到任务数量，不泄露任何价格。</small>
          </span>
        </label>
      </div>
    </Modal>
  );
}

export function ConfirmActionModal({
  title,
  subtitle,
  description,
  confirmLabel,
  path,
  body,
  tone = 'primary',
  icon,
  onClose,
  onDone
}: {
  title: string;
  subtitle?: string;
  description: ReactNode;
  confirmLabel: string;
  path: string;
  body?: unknown;
  tone?: 'primary' | 'dark';
  icon?: ReactNode;
  onClose: () => void;
  onDone: () => void;
}) {
  const { key } = useIntentKey('action-');
  const action = useActionState(onDone);
  const submit = () =>
    void action.run(
      () => api.post(path, body ?? {}, key),
      `${confirmLabel}成功`,
      '状态已按服务端校验结果更新'
    );

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant={tone} loading={action.submitting} onClick={submit} icon={icon}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="stack">
        {action.unknown ? <UnknownAlert retry={submit} submitting={action.submitting} /> : null}
        {action.error ? <Alert tone="danger">{action.error}</Alert> : null}
        <div className="confirm-body">{description}</div>
        <p className="muted-note">操作将写入业务记录、时间线与审计日志，并用幂等键防重复。</p>
      </div>
    </Modal>
  );
}

export function CancelOrderModal({
  orderId,
  orderNo,
  deadline,
  onClose,
  onDone
}: {
  orderId: string;
  orderNo: string;
  deadline: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [unknown, setUnknown] = useState(false);
  const { key } = useIntentKey('cancel-order-');
  const action = useActionState(onDone);
  const submit = async () => {
    if (!(await confirmWorkflow({ title: '确认执行该流程操作？', message: '该操作会推进订单状态并写入时间线与审计记录，提交后不能直接撤销。' }))) return;
    if (reason.trim().length < 2) {
      setError('请填写至少 2 个字符的撤销原因');
      return;
    }
    setError(null);
    setUnknown(false);
    void action.run(
      async () => {
        await api.post(`/orders/${orderId}/cancel`, { reason: reason.trim() }, key);
      },
      '订单已撤销',
      '撤销记录、原因和操作人已写入时间线与审计'
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="撤销订单"
      subtitle="谨慎操作：撤销后订单不再继续流转，且不能恢复"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="danger" loading={action.submitting} onClick={submit}>
            确认撤销
          </Button>
        </>
      }
    >
      <div className="stack">
        {unknown ? <UnknownAlert retry={submit} submitting={action.submitting} /> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {action.error ? <Alert tone="danger">{action.error}</Alert> : null}
        <Alert tone="warning" title={`仅限创建后 12 小时内`}>
          {orderNo} 的撤销窗口截止 {fmtDateTime(deadline)}（北京时间）。只有管理员可操作，且订单必须尚未建立采购单。
        </Alert>
        <Field label="撤销原因" required hint="会记录到订单时间线和审计日志，不会删除订单">
          <TextArea
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={200}
            placeholder="例如：客户临时取消（合成演示）"
          />
        </Field>
      </div>
    </Modal>
  );
}

export function QcDecisionModal({
  qc,
  onClose,
  onDone
}: {
  qc: OrderDetail['qc'][number];
  onClose: () => void;
  onDone: () => void;
}) {
  const hasDefect = qc.unqualifiedQty > 0;
  const [decision, setDecision] = useState<'PASS' | 'REWORK' | 'SCRAP' | 'MIXED'>(hasDefect ? 'REWORK' : 'PASS');
  const [reworkQty, setReworkQty] = useState(String(hasDefect ? qc.unqualifiedQty : 0));
  const [scrapQty, setScrapQty] = useState('0');
  const [splitError, setSplitError] = useState<string | null>(null);
  const [note, setNote] = useState(hasDefect ? '退回返工，补产后再送检' : '');
  const { key } = useIntentKey('qc-decision-');
  const action = useActionState(onDone);
  const submit = () => {
    if (decision === 'MIXED') {
      const rework = Number(reworkQty);
      const scrap = Number(scrapQty);
      if (!Number.isInteger(rework) || !Number.isInteger(scrap) || rework < 0 || scrap < 0) {
        setSplitError('返工量与报废量必须是非负整数');
        return;
      }
      if (rework + scrap !== qc.unqualifiedQty) {
        setSplitError(`返工 + 报废必须等于不合格数 ${qc.unqualifiedQty} 件`);
        return;
      }
      setSplitError(null);
      void action.run(
        () =>
          api.post(
            `/qc-records/${qc.id}/mixed-disposition`,
            { reworkQuantity: rework, scrapQuantity: scrap, note: note.trim() },
            key
          ),
        '已按数量混合处置',
        `合格 ${qc.qualifiedQty} 件放行，返工 ${rework} 件，报废 ${scrap} 件`
      );
      return;
    }
    void action.run(
      () => api.post(`/qc-records/${qc.id}/decision`, { decision, note: note.trim() }, key),
      decision === 'PASS' ? '质检已放行' : decision === 'REWORK' ? '已退回返工' : '已登记报废',
      decision === 'PASS'
        ? `放行 ${qc.qualifiedQty} 件，可进入包装`
        : '订单已退回生产，请补产不合格数量并重新送检'
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="处置质检结果"
      subtitle="品控录入并判定返工/报废；PASS 放行必须由管理员确认。"
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            loading={action.submitting}
            onClick={submit}
            variant={decision === 'PASS' ? 'primary' : 'danger'}
            icon={decision === 'PASS' ? <CheckCircle2 size={16} /> : <RotateCw size={16} />}
          >
            {decision === 'PASS'
              ? '确认 PASS 放行'
              : decision === 'REWORK'
                ? '确认退回返工'
                : decision === 'SCRAP'
                  ? '确认报废'
                  : '确认混合处置'}
          </Button>
        </>
      }
    >
      <div className="stack">
        {action.unknown ? <UnknownAlert retry={submit} submitting={action.submitting} /> : null}
        {action.error ? <Alert tone="danger">{action.error}</Alert> : null}
        {splitError ? <Alert tone="danger">{splitError}</Alert> : null}
        {qc.thresholdExceeded ? (
          <Alert tone="danger" title="不合格率超过 20%">
            本次不合格 {qc.unqualifiedQty} / 检验 {qc.inspectedQty}，已达预警阈值，请优先安排返工并记录原因。
          </Alert>
        ) : null}
        <div className="qc-summary">
          <div>
            <span>检验量</span>
            <strong>{qc.inspectedQty}</strong>
          </div>
          <div>
            <span>合格量</span>
            <strong className="positive">{qc.qualifiedQty}</strong>
          </div>
          <div>
            <span>不合格量</span>
            <strong className={hasDefect ? 'negative' : ''}>{qc.unqualifiedQty}</strong>
          </div>
          <div>
            <span>录入人</span>
            <strong className="small">{qc.inspectorName}</strong>
          </div>
        </div>

        {hasDefect ? (
          <Alert tone="warning" title="本次存在不合格品">
            {qc.unqualifiedQty} 件不合格，不能直接放行。选择返工或报废后，订单退回生产；补产后重新送检，合格量累计覆盖应交量才算质检完成。
          </Alert>
        ) : (
          <Alert tone="info" title="全检合格">
            确认后放行 {qc.qualifiedQty} 件进入包装。
          </Alert>
        )}

        <Field label="处置方式" hint={hasDefect ? '不合格品必须二选一' : '没有不合格品，只能放行'}>
          <div className="decision-options">
            <button
              type="button"
              className={`decision-option ${decision === 'PASS' ? 'decision-option-active' : ''} ${hasDefect ? 'decision-option-disabled' : ''}`}
              disabled={hasDefect}
              onClick={() => setDecision('PASS')}
            >
              <CheckCircle2 size={18} />
              <div>
                <strong>PASS · 放行合格品</strong>
                <span>{hasDefect ? '存在不合格品时不可选' : `放行 ${qc.qualifiedQty} 件，进入包装`}</span>
              </div>
            </button>
            <button
              type="button"
              className={`decision-option ${decision === 'REWORK' ? 'decision-option-active' : ''} ${hasDefect ? '' : 'decision-option-disabled'}`}
              disabled={!hasDefect}
              onClick={() => setDecision('REWORK')}
            >
              <RotateCw size={18} />
              <div>
                <strong>REWORK · 退回返工</strong>
                <span>不合格 {qc.unqualifiedQty} 件补产后重新送检</span>
              </div>
            </button>
            <button
              type="button"
              className={`decision-option ${decision === 'SCRAP' ? 'decision-option-active' : ''} ${hasDefect ? '' : 'decision-option-disabled'}`}
              disabled={!hasDefect}
              onClick={() => setDecision('SCRAP')}
            >
              <Trash2 size={18} />
              <div>
                <strong>SCRAP · 确认报废</strong>
                <span>不合格 {qc.unqualifiedQty} 件作废，需要重新补产</span>
              </div>
            </button>
            <button
              type="button"
              className={`decision-option ${decision === 'MIXED' ? 'decision-option-active' : ''} ${hasDefect ? '' : 'decision-option-disabled'}`}
              disabled={!hasDefect}
              onClick={() => setDecision('MIXED')}
            >
              <RotateCw size={18} />
              <div>
                <strong>MIXED · 按数量拆分</strong>
                <span>同一批不合格品分别返工与报废（如 2 返工 + 1 报废）</span>
              </div>
            </button>
          </div>
        </Field>

        {decision === 'MIXED' ? (
          <div className="form-grid two">
            <Field label="返工数量" required hint="生成关联原质检单的返工任务">
              <TextInput
                type="number"
                min={0}
                value={reworkQty}
                onChange={(event) => setReworkQty(event.target.value)}
              />
            </Field>
            <Field label="报废数量" required hint="返工 + 报废 = 不合格数">
              <TextInput
                type="number"
                min={0}
                value={scrapQty}
                onChange={(event) => setScrapQty(event.target.value)}
              />
            </Field>
          </div>
        ) : null}

        <Field label="处置备注" hint="会写入订单时间线与审计日志">
          <TextArea rows={2} value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} />
        </Field>
      </div>
    </Modal>
  );
}

export function WithdrawOrderModal({
  orderId,
  orderNo,
  currentStatusLabel,
  onClose,
  onDone
}: {
  orderId: string;
  orderNo: string;
  currentStatusLabel: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { key } = useIntentKey('order-withdraw-');
  const action = useActionState(onDone);

  const submit = async () => {
    if (!(await confirmWorkflow({ title: '确认执行该流程操作？', message: '该操作会推进订单状态并写入时间线与审计记录，提交后不能直接撤销。' }))) return;
    if (reason.trim().length < 4) {
      setError('请填写至少 4 个字的撤回原因');
      return;
    }
    setError(null);
    void action.run(
      () => api.post(`/orders/${orderId}/withdraw`, { reason: reason.trim() }, key),
      '订单已撤回',
      '订单停止流转并标记为已撤销，历史记录保留'
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="撤回订单"
      subtitle={`${orderNo} · 当前状态：${currentStatusLabel}`}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="danger" loading={action.submitting} onClick={submit}>
            确认撤回
          </Button>
        </>
      }
    >
      <div className="stack">
        {action.unknown ? <UnknownAlert retry={submit} submitting={action.submitting} /> : null}
        {action.error ? <Alert tone="danger">{action.error}</Alert> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Alert tone="warning" title="撤回会立即停止后续流转">
          已采购、生产中或待发货的订单撤回后不再出现在现场队列；已产生的采购、生产与质检记录会保留在时间线中。
        </Alert>
        <Field label="撤回原因" required hint="会写入订单时间线与审计日志，至少 4 个字">
          <TextArea
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="例如：客户取消订单 / 需求变更"
            maxLength={200}
          />
        </Field>
      </div>
    </Modal>
  );
}

export function DeleteOrderModal({
  orderId,
  orderNo,
  statusLabel,
  onClose,
  onDone
}: {
  orderId: string;
  orderNo: string;
  statusLabel: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [confirmText, setConfirmText] = useState('');
  const { key } = useIntentKey('order-delete-');
  const action = useActionState(onDone);

  const submit = async () => {
    if (!(await confirmWorkflow({ title: '确认执行该流程操作？', message: '该操作会推进订单状态并写入时间线与审计记录，提交后不能直接撤销。' }))) return;
    void action.run(
      () => api.delete(`/orders/${orderId}`, key),
      '订单已删除',
      '订单从列表与统计中移除，审计与时间线仍保留'
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="删除订单"
      subtitle={`${orderNo} · ${statusLabel}`}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="danger"
            loading={action.submitting}
            disabled={confirmText.trim() !== orderNo}
            onClick={submit}
          >
            永久删除
          </Button>
        </>
      }
    >
      <div className="stack">
        {action.unknown ? <UnknownAlert retry={submit} submitting={action.submitting} /> : null}
        {action.error ? <Alert tone="danger">{action.error}</Alert> : null}
        <Alert tone="danger" title="删除后不会出现在任何列表">
          只能删除已撤销、已撤回或已完成的订单。删除为标记删除：订单不再出现在列表、看板与流水中，
          但审计日志、时间线与月报文件仍保留，便于追责。
        </Alert>
        <Field label={`输入订单号 ${orderNo} 以确认`} required>
          <TextInput
            value={confirmText}
            onChange={(event) => setConfirmText(event.target.value)}
            placeholder={orderNo}
          />
        </Field>
      </div>
    </Modal>
  );
}

export function ProductionFeedbackModal({
  taskId,
  taskLabel,
  remaining,
  onClose,
  onDone
}: {
  taskId: string;
  taskLabel: string;
  remaining: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const action = useActionState(onDone);
  const { key } = useIntentKey('admin-feedback-');
  const [quantity, setQuantity] = useState(String(remaining));
  const [note, setNote] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);

  const submit = async () => {
    setFieldError(null);
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0) return setFieldError('完成数量必须是正整数');
    if (qty > remaining) return setFieldError('本次完成数量不能超过剩余 ' + remaining + ' 件');
    if (
      !(await confirmWorkflow({
        title: '确认代报生产完成？',
        message: taskLabel + '：本次登记完成 ' + qty + ' 件，将计入生产进度与成本。',
        confirmText: '确认登记'
      }))
    ) {
      return;
    }
    void action.run(
      () => api.post('/production-orders/' + taskId + '/feedbacks', { quantity: qty, note: note.trim() }, key),
      '生产完成已登记',
      '任务完成量已更新，全部完成后可下发质检'
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="登记生产完成"
      subtitle="管理员代报：用于承接部门暂无绑定员工或现场无法登录时补录生产反馈。"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button loading={action.submitting} className="admin-proxy-action" onClick={() => void submit()}>
            确认登记
          </Button>
        </>
      }
    >
      <div className="stack">
        {action.unknown ? <UnknownAlert retry={submit} submitting={action.submitting} /> : null}
        {action.error ? <Alert tone="danger">{action.error}</Alert> : null}
        {fieldError ? <Alert tone="danger">{fieldError}</Alert> : null}
        <div className="task-banner">
          <Factory size={18} />
          <div>
            <strong>生产任务</strong>
            <span>{taskLabel} · 剩余 {remaining} 件</span>
          </div>
        </div>
        <Field label="本次完成数量" required hint={'最多 ' + remaining + ' 件'}>
          <TextInput value={quantity} inputMode="numeric" onChange={(event) => setQuantity(event.target.value)} />
        </Field>
        <Field label="备注（可选）">
          <TextInput value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} placeholder="例如：部门无账号，管理员代报" />
        </Field>
        <p className="muted-note">
          代报会记录操作人为管理员；如需现场自行反馈，请在「基础数据 → 员工账号」把员工绑定到该任务所属部门。
        </p>
      </div>
    </Modal>
  );
}

/**
 * F（R07）生产扩展：超量授权、任意顺序回流、工艺档案。
 * 三个入口共用一个小弹窗，避免在订单详情页堆叠过多状态。
 */
export function ProductionExtras({
  orderId,
  task,
  departments,
  onDone
}: {
  orderId: string;
  task: { id: string; processName: string; quantity: number; producedQty: number };
  departments: DepartmentOption[];
  onDone: () => void;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<'overrun' | 'reflow' | 'process' | null>(null);
  const [extra, setExtra] = useState('1');
  const [reason, setReason] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [quantity, setQuantity] = useState(String(Math.max(1, task.quantity)));
  const [processName, setProcessName] = useState(task.processName);
  const [dueDate, setDueDate] = useState(today());
  const [parameterText, setParameterText] = useState('{\n  "转速": 1200\n}');
  const [records, setRecords] = useState<Array<{ id: string; processName: string; parameters: Record<string, string | number>; operatorName: string; note: string; createdAt: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { key, renew } = useIntentKey('production-extras-');

  const productionDepartments = departments.filter(
    (department) => department.active && department.category === 'PRODUCTION'
  );

  const open = async (next: 'overrun' | 'reflow' | 'process') => {
    setMode(next);
    setError(null);
    setReason('');
    setExtra('1');
    setDepartmentId(productionDepartments[0]?.id ?? '');
    setQuantity(String(Math.max(1, task.quantity)));
    setProcessName(task.processName);
    setDueDate(today());
    if (next === 'process') {
      setLoading(true);
      try {
        const result = await api.get<{ items: typeof records }>(`/production-orders/${task.id}/process-records`);
        setRecords(result.items);
      } catch (reasonValue) {
        setError(errorMessage(reasonValue));
      } finally {
        setLoading(false);
      }
    }
  };

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      if (mode === 'overrun') {
        const value = Number(extra);
        if (!Number.isInteger(value) || value <= 0) throw new Error('超量数量必须是正整数');
        if (reason.trim().length < 2) throw new Error('请填写超量原因');
        await api.post(`/production-orders/${task.id}/overrun-authorize`, { extraQuantity: value, reason: reason.trim() }, key);
        toast.success('已授权超量', `上限提高 ${value} 件，现场反馈时生效`);
      } else if (mode === 'reflow') {
        const value = Number(quantity);
        if (!departmentId) throw new Error('请选择回流部门');
        if (!Number.isInteger(value) || value <= 0) throw new Error('回流数量必须是正整数');
        if (reason.trim().length < 4) throw new Error('请填写至少 4 个字的回流原因');
        await api.post(
          `/orders/${orderId}/reflow-production`,
          { departmentId, quantity: value, processName: processName.trim(), reason: reason.trim(), dueDate },
          key
        );
        toast.success('已回流', `${value} 件回到生产，原因已记录`);
      } else if (mode === 'process') {
        let parameters: Record<string, string | number>;
        try {
          parameters = JSON.parse(parameterText) as Record<string, string | number>;
        } catch {
          throw new Error('参数必须是合法 JSON，例如 {"转速": 1200}');
        }
        await api.post(
          `/production-orders/${task.id}/process-records`,
          { processName: processName.trim(), parameters, note: reason.trim() },
          key
        );
        toast.success('工艺档案已保存');
        const refreshed = await api.get<{ items: typeof records }>(`/production-orders/${task.id}/process-records`);
        setRecords(refreshed.items);
        renew();
        setLoading(false);
        onDone();
        return;
      }
      renew();
      setMode(null);
      onDone();
    } catch (reasonValue) {
      setError(errorMessage(reasonValue));
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="task-admin-actions">
        <Button size="sm" variant="ghost" onClick={() => void open('overrun')}>
          超量授权
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void open('reflow')}>
          回流
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void open('process')}>
          工艺档案
        </Button>
      </div>
      <Modal
        open={mode !== null}
        onClose={() => setMode(null)}
        title={mode === 'overrun' ? '授权超量完成' : mode === 'reflow' ? '回流到生产部门' : '工艺档案'}
        subtitle={`${task.processName} · 计划 ${task.quantity} · 已完成 ${task.producedQty}`}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMode(null)}>
              关闭
            </Button>
            <Button loading={loading} onClick={() => void submit()}>
              {mode === 'process' ? '保存工艺记录' : '确认'}
            </Button>
          </>
        }
      >
        <div className="stack">
          {error ? <Alert tone="danger">{error}</Alert> : null}
          {mode === 'overrun' ? (
            <>
              <Alert tone="warning" title="超量需要理由">
                授权后，现场反馈可超过计划数量，上限为计划量 + 授权超量；未授权时超量会被拒绝。
              </Alert>
              <Field label="追加数量" required>
                <TextInput type="number" min={1} value={extra} onChange={(event) => setExtra(event.target.value)} />
              </Field>
              <Field label="超量原因" required>
                <TextArea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} />
              </Field>
            </>
          ) : null}
          {mode === 'reflow' ? (
            <>
              <Field label="回流部门" required hint="部门顺序不受工艺顺序限制">
                <Select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)}>
                  <option value="">请选择生产部门</option>
                  {productionDepartments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="form-grid two">
                <Field label="回流数量" required>
                  <TextInput type="number" min={1} value={quantity} onChange={(event) => setQuantity(event.target.value)} />
                </Field>
                <Field label="工艺名称" required>
                  <TextInput value={processName} onChange={(event) => setProcessName(event.target.value)} maxLength={50} />
                </Field>
              </div>
              <Field label="交期" required>
                <TextInput type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
              </Field>
              <Field label="回流原因" required>
                <TextArea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} />
              </Field>
            </>
          ) : null}
          {mode === 'process' ? (
            <>
              {records.length > 0 ? (
                <ul className="record-list">
                  {records.map((record) => (
                    <li key={record.id}>
                      <div>
                        <strong>
                          {record.processName} · {record.operatorName}
                        </strong>
                        <span>
                          {JSON.stringify(record.parameters)} · {fmtDateTime(record.createdAt)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted-note">暂无工艺记录。</p>
              )}
              <Field label="新增工序名称" required>
                <TextInput value={processName} onChange={(event) => setProcessName(event.target.value)} maxLength={50} />
              </Field>
              <Field label="工序参数（JSON）" hint='例如 {"转速": 1200, "进给": "0.15mm/r"}'>
                <TextArea rows={4} value={parameterText} onChange={(event) => setParameterText(event.target.value)} />
              </Field>
              <Field label="备注">
                <TextInput value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} />
              </Field>
            </>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
