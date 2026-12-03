import { useState } from 'react';
import { Factory } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { confirmWorkflow } from '../lib/confirm';
import { fmtDate } from '../lib/format';
import { useIntentKey } from '../lib/hooks';
import { Alert, Button, Field, TextInput, useToast } from './ui';

export interface ReadyOrder {
  orderId: string;
  orderNo: string;
  orderItemId: string;
  productName: string;
  spec: string;
  quantity: number;
  dueDate: string;
  remaining: number;
}

/** 生产部门自助接单：采购到货后直接下发本部门生产任务，无需管理员操作。 */
export function ReadyOrderCard({
  order,
  departmentId,
  onDone
}: {
  order: ReadyOrder;
  departmentId: string | null;
  onDone: () => void;
}) {
  const toast = useToast();
  const { key } = useIntentKey('ready-production-');
  const [quantity, setQuantity] = useState(String(order.remaining));
  const [processName, setProcessName] = useState('精加工与装配');
  const [unitPrice, setUnitPrice] = useState('');
  const [dueDate, setDueDate] = useState(order.dueDate || new Date().toISOString().slice(0, 10));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    if (!departmentId) return setError('当前账号未绑定生产部门，无法接单。请联系管理员在「基础数据 → 员工账号」编辑并绑定所属部门。');
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty <= 0 || qty > order.remaining) {
      return setError('接单数量必须是正整数，且不超过剩余可分配量');
    }
    if (!/^\d+(\.\d{1,2})?$/.test(unitPrice)) return setError('工艺单价格式不正确');
    if (!processName.trim()) return setError('请填写工艺名称');
    if (
      !(await confirmWorkflow({
        title: '确认接单并下发生产？',
        message: `订单 ${order.orderNo}：本次接单 ${qty} 件，工艺「${processName.trim()}」，单价 ¥${unitPrice}。接单后订单进入生产，不能直接撤回。`,
        confirmText: '确认接单'
      }))
    ) {
      return;
    }
    setSubmitting(true);
    try {
      await api.post(
        `/orders/${order.orderId}/production-orders`,
        {
          orderItemId: order.orderItemId,
          departmentId,
          assigneeId: null,
          processName: processName.trim(),
          quantity: qty,
          unitPrice,
          dueDate,
          priceVisible: false
        },
        key
      );
      toast.success('已接单并下发生产', `订单 ${order.orderNo} 进入生产`);
      onDone();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <article className="tablet-task ready-order-card">
      <header className="tablet-task-head">
        <div>
          <span className="task-order-no mono">{order.orderNo}</span>
          <h3>{order.productName}</h3>
          <p>
            {order.spec || '无规格'} · 订单 {order.quantity} 件 · 剩余可接 {order.remaining} 件 · 交期 {fmtDate(order.dueDate)}
          </p>
        </div>
        <span className="tablet-task-icon tone-teal">
          <Factory size={20} />
        </span>
      </header>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="form-grid ready-order-form">
        <Field label="本次接单数量" required>
          <TextInput value={quantity} inputMode="numeric" onChange={(event) => setQuantity(event.target.value)} />
        </Field>
        <Field label="工艺名称" required>
          <TextInput value={processName} onChange={(event) => setProcessName(event.target.value)} maxLength={50} />
        </Field>
        <Field label="工艺单价（元）" required>
          <TextInput value={unitPrice} inputMode="decimal" onChange={(event) => setUnitPrice(event.target.value)} placeholder="1.20" />
        </Field>
        <Field label="生产交期" required>
          <TextInput type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        </Field>
      </div>
      <Button loading={submitting} onClick={() => void submit()}>
        接单并下发生产
      </Button>
    </article>
  );
}