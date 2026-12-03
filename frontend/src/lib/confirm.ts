interface ConfirmOptions {
  title?: string;
  message?: string;
  note?: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'primary' | 'danger';
}

/**
 * 流程操作二次确认。使用命令式 DOM 弹窗，不依赖 React 上下文，
 * 便于在任意提交函数里 `if (!(await confirmWorkflow(...))) return;`。
 */
export function confirmWorkflow(options: ConfirmOptions = {}): Promise<boolean> {
  const {
    title = '确认执行该操作？',
    message = '该操作会推进订单流程并写入业务记录，提交后不能直接撤销。',
    note = '请再次核对订单、数量与操作对象，避免误操作。',
    confirmText = '确认执行',
    cancelText = '取消',
    tone = 'primary'
  } = options;

  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-panel" role="dialog" aria-modal="true" aria-label="${escapeAttr(title)}">
        <div class="confirm-head">
          <span class="confirm-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
          </span>
          <div class="confirm-copy">
            <strong></strong>
            <p class="confirm-message"></p>
            <p class="confirm-note"></p>
          </div>
        </div>
        <div class="confirm-actions">
          <button type="button" class="btn btn-ghost btn-md confirm-cancel"></button>
          <button type="button" class="btn btn-${tone} btn-md confirm-ok"></button>
        </div>
      </div>
    `;
    const q = <T extends Element>(selector: string) => overlay.querySelector<T>(selector)!;
    q<HTMLElement>('.confirm-copy strong').textContent = title;
    q<HTMLElement>('.confirm-message').textContent = message;
    q<HTMLElement>('.confirm-note').textContent = note;
    const cancel = q<HTMLButtonElement>('.confirm-cancel');
    const ok = q<HTMLButtonElement>('.confirm-ok');
    cancel.textContent = cancelText;
    ok.textContent = confirmText;

    const close = (value: boolean) => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      resolve(value);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(false);
      if (event.key === 'Enter') close(true);
    };

    cancel.addEventListener('click', () => close(false));
    ok.addEventListener('click', () => close(true));
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) close(false);
    });
    document.addEventListener('keydown', onKey);

    document.body.appendChild(overlay);
    window.setTimeout(() => ok.focus(), 10);
  });
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}