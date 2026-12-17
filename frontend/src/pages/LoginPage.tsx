import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Boxes,
  Check,
  Eye,
  EyeOff,
  Factory,
  LockKeyhole,
  PackageCheck,
  ShieldCheck,
  Truck,
  UserRound
} from 'lucide-react';
import { useAuth, homeForRole } from '../app/AuthContext';
import { api, errorMessage, ApiError } from '../lib/api';
import type { DemoAccount, Role } from '../lib/types';

const ROLE_META: Record<Role, { label: string; icon: typeof UserRound }> = {
  ADMIN: { label: '管理员', icon: Boxes },
  LOGISTICS: { label: '物流', icon: Truck },
  PRODUCTION: { label: '生产', icon: Factory },
  QC: { label: '品控', icon: ShieldCheck },
  PACKING: { label: '包装', icon: PackageCheck }
};

const FLOW = ['建单', '采购', '到货', '生产', '质检', '包装', '发货'];

const FLOATERS = [
  { tag: '采购到货', text: 'SO-2026-0118', className: 'is-a' },
  { tag: '质检放行', text: '抽检 100% 通过', className: 'is-b' },
  { tag: '发货完成', text: '次日达 · 已签收', className: 'is-c' }
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('Demo@2026');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<DemoAccount[] | null>(null);
  const [selected, setSelected] = useState<string | null>('admin');
  const panelRef = useRef<HTMLElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api
      .get<DemoAccount[]>('/auth/demo-accounts')
      .then(setAccounts)
      .catch(() => setAccounts(null));
  }, []);

  // 指针柔光：整页跟随，只写 CSS 变量并逐帧合并，避免每个 pointermove 都触发布局计算。
  // 用户开启“减少动态效果”时不绑定监听。
  useEffect(() => {
    const panel = panelRef.current;
    const page = pageRef.current;
    if (!panel || !page) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;

    let frame = 0;
    let gx = window.innerWidth * 0.62;
    let gy = window.innerHeight * 0.3;
    let px = 68;
    let py = 22;

    const apply = () => {
      frame = 0;
      document.documentElement.style.setProperty('--gx', `${gx}px`);
      document.documentElement.style.setProperty('--gy', `${gy}px`);
      panel.style.setProperty('--mx', `${px}%`);
      panel.style.setProperty('--my', `${py}%`);
    };

    const onMove = (event: PointerEvent) => {
      gx = event.clientX;
      gy = event.clientY;
      const rect = panel.getBoundingClientRect();
      px = ((event.clientX - rect.left) / rect.width) * 100;
      py = ((event.clientY - rect.top) / rect.height) * 100;
      page.classList.add('is-pointer-active');
      if (!frame) frame = window.requestAnimationFrame(apply);
    };

    const onLeave = () => page.classList.remove('is-pointer-active');

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const choose = (account: DemoAccount) => {
    setUsername(account.username);
    setPassword(account.password);
    setSelected(account.username);
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await login(username.trim(), password);
      const state = location.state as { from?: string } | null;
      const target = state?.from && state.from !== '/login' ? state.from : homeForRole(user.role);
      navigate(target, { replace: true });
    } catch (reason) {
      const details = reason instanceof ApiError ? (reason.details as { deviceId?: string } | undefined) : undefined;
      setError(
        details?.deviceId
          ? `${errorMessage(reason)}\n设备标识：${details.deviceId}`
          : errorMessage(reason)
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-split" data-auth-page="true" ref={pageRef}>
      <div className="auth-cursor-glow" aria-hidden="true" />
      <aside className="auth-brand-panel" ref={panelRef}>
        <div className="auth-brand-panel-bg" aria-hidden="true" />
        <div className="auth-aurora" aria-hidden="true">
          <span className="auth-aurora-a" />
          <span className="auth-aurora-b" />
        </div>

        <div className="auth-floaters" aria-hidden="true">
          {FLOATERS.map((item) => (
            <span key={item.tag} className={`auth-floater ${item.className}`}>
              <em>{item.tag}</em>
              <b>{item.text}</b>
            </span>
          ))}
        </div>

        <div className="auth-brand-top">
          <span className="auth-brand-mark" aria-hidden="true">厂</span>
          <div className="auth-brand-copy">
            <strong>厂序</strong>
            <small>FACTORYFLOW / 工厂业务协同</small>
          </div>
        </div>

        <div className="auth-brand-main">
          <div className="auth-brand-hero">
            <p className="auth-brand-eyebrow">ORDER TO DELIVERY</p>
            <h1>
              让一张订单，
              <br />
              走完整个工厂。
            </h1>
            <p className="auth-brand-lede">
              从采购到发货，把分散在车间、仓库和办公室里的动作，收进同一份可追溯的业务记录。
            </p>
          </div>

          <div className="auth-flow" aria-label="业务流程">
            {FLOW.map((step, index) => (
              <div key={step} className="auth-flow-step" style={{ ['--i' as string]: index }}>
                <span className="auth-flow-index">{String(index + 1).padStart(2, '0')}</span>
                <span className="auth-flow-label">{step}</span>
                {index < FLOW.length - 1 ? <span className="auth-flow-line" aria-hidden="true" /> : null}
              </div>
            ))}
          </div>
        </div>

        <div className="auth-brand-foot">
          <div className="auth-facts">
            <div>
              <strong>5</strong>
              <span>业务角色</span>
            </div>
            <div>
              <strong>9</strong>
              <span>流程阶段</span>
            </div>
            <div>
              <strong>1</strong>
              <span>真实数据源</span>
            </div>
          </div>
          <p className="auth-brand-note">合成演示环境 · 不含真实客户、员工或生产数据</p>
        </div>
      </aside>

      <main className="auth-form-panel">
        <div className="auth-form-inner">
          <header className="auth-form-head">
            <h2>登录协同系统</h2>
            <p>使用分配的业务账号登录，系统按角色隔离数据与权限。</p>
          </header>

          <form className="auth-card" onSubmit={submit} noValidate>
            {error ? (
              <div className="auth-flash" role="alert" style={{ whiteSpace: 'pre-line' }}>
                {error}
              </div>
            ) : null}

            <div className="auth-field">
              <label htmlFor="login-username">账号</label>
              <input
                id="login-username"
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  setSelected(null);
                }}
                autoComplete="username"
                placeholder="请输入账号"
                required
              />
            </div>

            <div className="auth-field">
              <label htmlFor="login-password">密码</label>
              <div className="auth-password">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder="请输入密码"
                  required
                />
                <button
                  type="button"
                  className="auth-eye"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <button type="submit" className="auth-submit" disabled={loading}>
              {loading ? '正在登录…' : '登录'}
              {loading ? null : <ArrowRight size={17} />}
            </button>
          </form>

          <section className="auth-callout" aria-label="演示身份">
            <div className="auth-callout-head">
              <p className="auth-callout-title">演示身份</p>
              <p className="auth-callout-note">点击填入合成账号</p>
            </div>
            {accounts === null ? (
              <p className="auth-callout-loading">正在读取演示账号…</p>
            ) : accounts.length === 0 ? (
              <p className="auth-callout-loading">当前环境未开放演示账号</p>
            ) : (
              <ul className="auth-roles">
                {accounts.map((account) => {
                  const meta = ROLE_META[account.role];
                  const Icon = meta.icon;
                  const isSelected = selected === account.username;
                  return (
                    <li key={account.username}>
                      <button
                        type="button"
                        className={isSelected ? 'auth-role is-selected' : 'auth-role'}
                        onClick={() => choose(account)}
                        aria-pressed={isSelected}
                      >
                        <span className="auth-role-icon" data-role={account.role.toLowerCase()}>
                          <Icon size={15} />
                        </span>
                        <span className="auth-role-copy">
                          <span className="auth-role-name">{meta.label}</span>
                          <span className="auth-role-user">{account.displayName}</span>
                        </span>
                        {isSelected ? <Check size={15} className="auth-role-check" /> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <footer className="auth-meta">
            <span>v1.18.0</span>
            <span aria-hidden="true">·</span>
            <span>业务时区 北京时间 UTC+08:00</span>
            <span aria-hidden="true">·</span>
            <span>合成演示环境</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
