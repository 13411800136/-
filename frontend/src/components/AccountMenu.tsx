import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  ScrollText,
  Settings
} from 'lucide-react';
import { useAuth } from '../app/AuthContext';
import { confirmWorkflow } from '../lib/confirm';
import { initials } from '../lib/format';
import type { Role } from '../lib/types';

const ROLE_LABELS: Record<Role, string> = {
  ADMIN: '管理员',
  LOGISTICS: '物流',
  PRODUCTION: '效率验证',
  QC: '品控',
  PACKING: '包装'
};

const ROLE_HOME: Record<Role, string> = {
  ADMIN: '/admin',
  LOGISTICS: '/tablet/logistics',
  PRODUCTION: '/tablet/production',
  QC: '/tablet/qc',
  PACKING: '/tablet/packing'
};

interface AccountLink {
  to: string;
  label: string;
  icon: typeof Bell;
}

/** 顶栏账号入口：快速跳转常用页面、查看当前身份并退出登录。 */
export function AccountMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  const isAdmin = user.role === 'ADMIN';
  const links: AccountLink[] = isAdmin
    ? [
        { to: '/admin', label: '业务看板', icon: LayoutDashboard },
        { to: '/admin/notifications', label: '通知中心', icon: Bell },
        { to: '/messages', label: '内部消息', icon: MessageSquare },
        { to: '/admin/audit', label: '审计日志', icon: ScrollText },
        { to: '/admin/settings', label: '系统设置', icon: Settings }
      ]
    : [
        { to: ROLE_HOME[user.role], label: '我的工作台', icon: LayoutDashboard },
        { to: '/messages', label: '内部消息', icon: MessageSquare },
        { to: '/tablet/exceptions', label: '异常上报', icon: AlertTriangle }
      ];

  const onLogout = async () => {
    const confirmed = await confirmWorkflow({
      title: '确认退出登录？',
      message: '退出后需要重新输入账号和密码，本机草稿与业务数据不会被删除。',
      confirmText: '确认退出',
      tone: 'danger'
    });
    if (!confirmed) return;
    setLoggingOut(true);
    setOpen(false);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className={`account-trigger${open ? ' is-open' : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="账号菜单"
      >
        <span className="topbar-avatar">{initials(user.displayName)}</span>
        <span className="account-trigger-copy">
          <strong>{user.displayName}</strong>
          <small>{isAdmin ? '系统管理' : user.departmentName ?? ROLE_LABELS[user.role]}</small>
        </span>
        <ChevronDown size={14} className={open ? 'account-chevron is-open' : 'account-chevron'} />
      </button>

      {open ? (
        <div className="account-panel" role="menu" aria-label="账号菜单">
          <div className="account-head">
            <span className="topbar-avatar account-avatar-lg">{initials(user.displayName)}</span>
            <div>
              <strong>{user.displayName}</strong>
              <span>
                {ROLE_LABELS[user.role]}
                {user.departmentName ? ` · ${user.departmentName}` : ' · 全流程'}
              </span>
            </div>
          </div>
          <div className="account-links">
            {links.map((item) => {
              const Icon = item.icon;
              return (
                <Link key={item.to} to={item.to} className="account-link" onClick={() => setOpen(false)}>
                  <Icon size={16} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
          <button type="button" className="account-logout" disabled={loggingOut} onClick={() => void onLogout()}>
            <LogOut size={16} />
            {loggingOut ? '正在退出…' : '退出登录'}
          </button>
        </div>
      ) : null}
    </div>
  );
}