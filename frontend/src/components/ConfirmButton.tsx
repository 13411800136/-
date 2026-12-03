import { useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, Modal } from './ui';

interface ConfirmButtonProps {
  children: ReactNode;
  onConfirm: () => void;
  confirmTitle?: string;
  confirmMessage?: ReactNode;
  confirmText?: string;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
  className?: string;
  type?: 'button' | 'submit';
}

/**
 * 流程操作二次确认按钮：第一次点击只打开确认框，确认后才执行原动作。
 * 用于所有会推进订单状态或写入业务记录的操作，降低误触风险。
 */
export function ConfirmButton({
  children,
  onConfirm,
  confirmTitle = '确认执行该操作？',
  confirmMessage,
  confirmText = '确认执行',
  loading = false,
  disabled = false,
  variant = 'primary',
  size = 'md',
  icon,
  className,
  type = 'button'
}: ConfirmButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type={type}
        variant={variant}
        size={size}
        icon={icon}
        loading={loading}
        disabled={disabled}
        className={className}
        onClick={() => setOpen(true)}
      >
        {children}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={confirmTitle}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              {confirmText}
            </Button>
          </>
        }
      >
        <div className="confirm-body">
          <span className="confirm-icon">
            <AlertTriangle size={20} />
          </span>
          <div>
            <p className="confirm-message">{confirmMessage ?? '该操作会推进订单流程并写入业务记录，提交后不能直接撤销。'}</p>
            <p className="confirm-note">请再次核对订单、数量与操作对象，避免误操作。</p>
          </div>
        </div>
      </Modal>
    </>
  );
}