import { Fragment } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronRight } from 'lucide-react';
import { useAuth } from '../app/AuthContext';
import type { Role } from '../lib/types';

interface ProcessStage {
  key: string;
  no: string;
  label: string;
  adminTo: string;
  roleTo?: string;
  roles: Role[];
}

const STAGES: ProcessStage[] = [
  { key: 'create', no: '01', label: '建单', adminTo: '/admin/orders/new', roles: ['ADMIN'] },
  { key: 'purchase', no: '02', label: '采购', adminTo: '/admin/orders?status=PURCHASING', roles: ['ADMIN'] },
  { key: 'arrival', no: '03', label: '到货', adminTo: '/admin/orders?status=PURCHASING', roleTo: '/tablet/logistics', roles: ['ADMIN', 'LOGISTICS'] },
  { key: 'production', no: '04', label: '生产', adminTo: '/admin/orders?status=IN_PRODUCTION', roleTo: '/tablet/production', roles: ['ADMIN', 'PRODUCTION'] },
  { key: 'qc', no: '05', label: '质检', adminTo: '/admin/orders?status=PENDING_QC', roleTo: '/tablet/qc', roles: ['ADMIN', 'QC'] },
  { key: 'packing', no: '06', label: '包装', adminTo: '/admin/orders?status=PACKING', roleTo: '/tablet/packing', roles: ['ADMIN', 'PACKING'] },
  { key: 'shipping', no: '07', label: '发货', adminTo: '/admin/orders?status=SHIPPING', roleTo: '/tablet/logistics', roles: ['ADMIN', 'LOGISTICS'] }
];

const ROLE_LABELS: Record<Role, string> = {
  ADMIN: '管理员',
  LOGISTICS: '物流',
  PRODUCTION: '生产',
  QC: '品控',
  PACKING: '包装'
};

function activeStage(pathname: string, status: string, userRole: Role): string {
  if (pathname.startsWith('/admin/orders/new')) return 'create';
  if (pathname.startsWith('/admin/orders') && status) {
    const statusToStage: Record<string, string> = {
      PURCHASING: 'purchase',
      IN_PRODUCTION: 'production',
      PENDING_QC: 'qc',
      PACKING: 'packing',
      SHIPPING: 'shipping'
    };
    return statusToStage[status] ?? '';
  }
  if (pathname.startsWith('/tablet/logistics')) return userRole === 'LOGISTICS' ? 'arrival' : '';
  if (pathname.startsWith('/tablet/production')) return 'production';
  if (pathname.startsWith('/tablet/qc')) return 'qc';
  if (pathname.startsWith('/tablet/packing')) return 'packing';
  return '';
}

export function ProcessRail() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  if (!user) return null;

  const status = params.get('status') ?? '';
  const active = activeStage(location.pathname, status, user.role);
  const activeIndex = STAGES.findIndex((stage) => stage.key === active);
  const roleLabel = ROLE_LABELS[user.role];

  return (
    <section className="process-rail" aria-label="订单流程">
      <div className="process-rail-head">
        <div className="process-rail-title-wrap">
          <span className="process-rail-kicker">WORKFLOW</span>
          <strong className="process-rail-title">订单流程</strong>
        </div>
        <span className="process-rail-identity">
          当前身份 <strong>{roleLabel}</strong>
        </span>
      </div>
      <div className="process-track" role="list">
        {STAGES.map((stage, index) => {
          const canAccess = stage.roles.includes(user.role);
          const to = user.role === 'ADMIN' ? stage.adminTo : stage.roleTo;
          const state =
            activeIndex < 0 ? 'idle' : index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'todo';
          const stateLabel =
            state === 'done' ? '已完成' : state === 'active' ? '当前阶段' : canAccess ? '待处理' : '不可操作';
          return (
            <Fragment key={stage.key}>
              <button
                type="button"
                role="listitem"
                className={`process-step is-${state}${canAccess ? '' : ' is-disabled'}`}
                disabled={!canAccess || !to}
                title={canAccess ? `进入${stage.label}工作区` : `当前身份不可操作${stage.label}，请切换演示身份`}
                aria-current={state === 'active' ? 'step' : undefined}
                onClick={() => {
                  if (to) navigate(to);
                }}
              >
                <span className="process-marker">
                  {state === 'done' ? <Check size={13} strokeWidth={2.4} /> : stage.no}
                </span>
                <span className="process-copy">
                  <span className="process-label">{stage.label}</span>
                  <span className="process-state">{stateLabel}</span>
                </span>
              </button>
              {index < STAGES.length - 1 ? (
                <span className={`process-link${index < activeIndex ? ' is-done' : ''}`} aria-hidden="true">
                  <ChevronRight size={12} />
                </span>
              ) : null}
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}