import { X } from 'lucide-react';
import { useOrderFocus } from '../lib/hooks';

/**
 * 全局搜索定位到现场工作台时的提示条。
 * 只做客户端筛选，不改变服务端职责范围；清除后恢复完整队列。
 */
export function OrderFocusBar() {
  const { orderFocus, clearOrderFocus } = useOrderFocus();
  if (!orderFocus) return null;
  return (
    <div className="order-focus-bar" role="status">
      <span>
        已定位订单 <strong className="mono">{orderFocus}</strong>，当前只显示该订单的任务。
      </span>
      <button type="button" onClick={clearOrderFocus} aria-label="清除订单定位">
        <X size={13} />
        显示全部
      </button>
    </div>
  );
}