import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CircleDollarSign, Factory, MessageSquare, Package, PackageCheck, Search, ShieldCheck, Truck, UserRound, X } from 'lucide-react';
import { api } from '../lib/api';
import type { OrderStatus } from '../lib/types';
import { useAuth } from './AuthContext';

interface SearchOrder {
  id: string;
  orderNo: string;
  customerName: string;
  productName: string;
  status: OrderStatus;
  statusLabel: string;
  dueDate: string;
}

interface SearchCustomer {
  id: string;
  code: string;
  name: string;
  contact: string;
}

interface SearchPart {
  id: string;
  code: string;
  name: string;
  spec: string;
}

interface SearchResponse {
  query: string;
  orders: SearchOrder[];
  customers: SearchCustomer[];
  parts: SearchPart[];
  total: number;
}

interface SearchItem {
  key: string;
  group: '快捷操作' | '订单' | '客户' | '配件';
  title: string;
  meta: string;
  icon: typeof Search;
  href: string;
}

const ADMIN_QUICK_LINKS: SearchItem[] = [
  { key: 'quick-order-new', group: '快捷操作', title: '新建订单', meta: '创建一张新的客户订单', icon: ArrowRight, href: '/admin/orders/new' },
  { key: 'quick-orders', group: '快捷操作', title: '订单协同', meta: '查看订单列表与归档', icon: ArrowRight, href: '/admin/orders' },
  { key: 'quick-exceptions', group: '快捷操作', title: '现场异常', meta: '查看待处理的现场异常', icon: ArrowRight, href: '/admin/exceptions' },
  { key: 'quick-notifications', group: '快捷操作', title: '通知中心', meta: '查看未读通知', icon: ArrowRight, href: '/admin/notifications' }
];

const ROLE_QUICK_LINKS: Record<string, SearchItem[]> = {
  LOGISTICS: [
    { key: 'quick-logistics', group: '快捷操作', title: '物流工作台', meta: '到货与发货登记', icon: Truck, href: '/tablet/logistics' },
    { key: 'quick-exceptions', group: '快捷操作', title: '异常上报', meta: '上报并跟踪现场异常', icon: AlertTriangle, href: '/tablet/exceptions' },
    { key: 'quick-messages', group: '快捷操作', title: '内部消息', meta: '与管理员和其他角色沟通', icon: MessageSquare, href: '/messages' }
  ],
  PRODUCTION: [
    { key: 'quick-production', group: '快捷操作', title: '生产任务', meta: '查看本部门待反馈任务', icon: Factory, href: '/tablet/production' },
    { key: 'quick-exceptions', group: '快捷操作', title: '异常上报', meta: '上报并跟踪现场异常', icon: AlertTriangle, href: '/tablet/exceptions' },
    { key: 'quick-messages', group: '快捷操作', title: '内部消息', meta: '与管理员和其他角色沟通', icon: MessageSquare, href: '/messages' }
  ],
  QC: [
    { key: 'quick-qc', group: '快捷操作', title: '质检队列', meta: '查看待检任务', icon: ShieldCheck, href: '/tablet/qc' },
    { key: 'quick-exceptions', group: '快捷操作', title: '异常上报', meta: '上报并跟踪现场异常', icon: AlertTriangle, href: '/tablet/exceptions' },
    { key: 'quick-messages', group: '快捷操作', title: '内部消息', meta: '与管理员和其他角色沟通', icon: MessageSquare, href: '/messages' }
  ],
  PACKING: [
    { key: 'quick-packing', group: '快捷操作', title: '包装队列', meta: '查看待包装任务', icon: PackageCheck, href: '/tablet/packing' },
    { key: 'quick-exceptions', group: '快捷操作', title: '异常上报', meta: '上报并跟踪现场异常', icon: AlertTriangle, href: '/tablet/exceptions' },
    { key: 'quick-messages', group: '快捷操作', title: '内部消息', meta: '与管理员和其他角色沟通', icon: MessageSquare, href: '/messages' }
  ]
};

const ROLE_WORKBENCH: Record<string, string> = {
  LOGISTICS: '/tablet/logistics',
  PRODUCTION: '/tablet/production',
  QC: '/tablet/qc',
  PACKING: '/tablet/packing'
};

const ROLE_SEARCH_HINT: Record<string, string> = {
  LOGISTICS: '搜索本职责范围内的订单号、客户或产品',
  PRODUCTION: '搜索本部门在产订单号、客户或产品',
  QC: '搜索待质检订单号、客户或产品',
  PACKING: '搜索待包装订单号、客户或产品'
};

export function GlobalSearch() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const role = user?.role ?? 'ADMIN';
  const isAdmin = role === 'ADMIN';
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const requestId = useRef(0);
  const timer = useRef<number | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    setActive(0);
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [close]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current);
    const keyword = query.trim();
    if (!keyword) {
      setData(null);
      setLoading(false);
      return;
    }
    timer.current = window.setTimeout(() => {
      const id = requestId.current + 1;
      requestId.current = id;
      setLoading(true);
      api
        .get<SearchResponse>(`/search?q=${encodeURIComponent(keyword)}&limit=6`)
        .then((result) => {
          if (requestId.current === id) {
            setData(result);
            setActive(0);
          }
        })
        .catch(() => {
          if (requestId.current === id) setData(null);
        })
        .finally(() => {
          if (requestId.current === id) setLoading(false);
        });
    }, 220);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [query]);

  const items = useMemo<SearchItem[]>(() => {
    const quickLinks = isAdmin ? ADMIN_QUICK_LINKS : ROLE_QUICK_LINKS[role] ?? [];
    if (!query.trim()) return quickLinks;
    if (!data) return [];
    const orderHref = (order: SearchOrder) => {
      if (isAdmin) return `/admin/orders/${order.id}`;
      const workbench = ROLE_WORKBENCH[role] ?? '/';
      return `${workbench}?order=${encodeURIComponent(order.orderNo)}`;
    };
    const result: SearchItem[] = [];
    for (const order of data.orders) {
      result.push({
        key: `order-${order.id}`,
        group: '订单',
        title: order.orderNo,
        meta: [order.customerName, order.productName, order.statusLabel].filter(Boolean).join(' · '),
        icon: CircleDollarSign,
        href: orderHref(order)
      });
    }
    for (const customer of data.customers) {
      result.push({
        key: `customer-${customer.id}`,
        group: '客户',
        title: customer.name,
        meta: [customer.code, customer.contact].filter(Boolean).join(' · '),
        icon: UserRound,
        href: `/admin/master?tab=customers&q=${encodeURIComponent(customer.name)}`
      });
    }
    for (const part of data.parts) {
      result.push({
        key: `part-${part.id}`,
        group: '配件',
        title: part.name,
        meta: [part.code, part.spec].filter(Boolean).join(' · '),
        icon: Package,
        href: `/admin/master?tab=parts&q=${encodeURIComponent(part.name)}`
      });
    }
    return result;
  }, [data, isAdmin, query, role]);

  const groups = useMemo(() => {
    const map = new Map<string, SearchItem[]>();
    for (const item of items) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return [...map.entries()];
  }, [items]);

  const go = (item: SearchItem) => {
    close();
    setQuery('');
    navigate(item.href);
  };

  const submit = () => {
    if (items[active]) {
      go(items[active]);
      return;
    }
    if (query.trim() && isAdmin) {
      close();
      navigate(`/admin/orders?keyword=${encodeURIComponent(query.trim())}`);
      setQuery('');
    }
  };

  return (
    <div className={open ? 'global-search global-search-open' : 'global-search'} ref={rootRef}>
      <div className="global-search-input" onClick={() => { setOpen(true); inputRef.current?.focus(); }}>
        <Search size={15} />
        <input
          ref={inputRef}
          value={query}
          placeholder={ROLE_SEARCH_HINT[role] ?? '搜索订单号、客户、产品'}
          aria-label="全局搜索"
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              close();
              inputRef.current?.blur();
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              setActive((value) => (items.length ? (value + 1) % items.length : 0));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((value) => (items.length ? (value - 1 + items.length) % items.length : 0));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className="global-search-clear"
            aria-label="清空搜索"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        ) : (
          <kbd className="global-search-kbd">Ctrl K</kbd>
        )}
      </div>

      {open ? (
        <div className="global-search-panel" role="listbox" aria-label="搜索结果">
          {loading ? <div className="global-search-empty">正在搜索…</div> : null}
          {!loading && items.length === 0 ? (
            <div className="global-search-empty">
              {query.trim() ? `没有找到与「${query.trim()}」相关的结果` : '输入关键词开始搜索'}
            </div>
          ) : null}
          {!loading
            ? groups.map(([group, groupItems]) => (
                <div className="global-search-group" key={group}>
                  <div className="global-search-label">{group}</div>
                  {groupItems.map((item) => {
                    const index = items.indexOf(item);
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="option"
                        aria-selected={index === active}
                        className={index === active ? 'global-search-item global-search-item-active' : 'global-search-item'}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => go(item)}
                      >
                        <Icon size={16} />
                        <span className="global-search-item-main">
                          <span className="global-search-item-title">{item.title}</span>
                          <span className="global-search-item-meta">{item.meta}</span>
                        </span>
                        <ArrowRight size={14} />
                      </button>
                    );
                  })}
                </div>
              ))
            : null}
          {query.trim() && !loading ? (
            <div className="global-search-footer">
              <span>找到 {data?.total ?? 0} 条结果</span>
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    navigate(`/admin/orders?keyword=${encodeURIComponent(query.trim())}`);
                    setQuery('');
                  }}
                >
                  在订单列表中查看全部
                </button>
              ) : (
                <span>结果限定在当前职责范围内</span>
              )}
            </div>
          ) : null}
          {!query.trim() ? (
            <div className="global-search-footer">
              <span>Enter 打开 · Esc 关闭 · Ctrl K 聚焦</span>
              <span>{isAdmin ? '按订单号、客户或产品搜索' : ROLE_SEARCH_HINT[role] ?? ''}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}