import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCheck, MessageSquare, Plus, RefreshCw, Search, Send, ShoppingBag } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage, isUnknownResult } from '../lib/api';
import { fmtDate } from '../lib/format';
import { useAsync, useDocumentTitle, useIntentKey } from '../lib/hooks';
import { useAuth } from '../app/AuthContext';
import type { MessageItem } from '../lib/types';
import { Button, ErrorState, LoadingState, useToast } from '../components/ui';

interface ConversationUser {
  id: string;
  displayName: string;
  role: string;
  departmentName: string | null;
}

interface ConversationLastMessage {
  id: string;
  body: string;
  createdAt: string;
  mine: boolean;
  read: boolean;
}

interface ConversationSummary {
  user: ConversationUser;
  lastMessage: ConversationLastMessage | null;
  unreadCount: number;
}

interface ConversationsResponse {
  items: ConversationSummary[];
}

interface ThreadResponse {
  user: ConversationUser;
  messages: MessageItem[];
  unreadCount: number;
}

interface OrderOption {
  id: string;
  orderNo: string;
  productName: string;
  status: string;
}

const ROLE_LABELS: Record<string, string> = {
  ADMIN: '管理员',
  LOGISTICS: '物流',
  PRODUCTION: '效率验证',
  QC: '品控',
  PACKING: '包装'
};

function avatarText(name: string): string {
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? name;
  return last.slice(0, 2);
}

const ROLE_TONES: Record<string, string> = {
  ADMIN: 'admin',
  LOGISTICS: 'logistics',
  PRODUCTION: 'production',
  QC: 'qc',
  PACKING: 'packing'
};

function dayLabel(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return '今天';
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === yesterday.toDateString()) return '昨天';
  return fmtDate(iso);
}

function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(iso));
}

function listTime(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return timeLabel(iso);
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(date);
}

export function MessagesPage() {
  useDocumentTitle('内部消息');
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');
  const [body, setBody] = useState('');
  const [orderId, setOrderId] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mobileThread, setMobileThread] = useState(false);
  const { key, renew } = useIntentKey('message-');
  const threadEndRef = useRef<HTMLDivElement>(null);

  const conversations = useAsync<ConversationsResponse>(() => api.get('/messages/conversations'), []);
  const thread = useAsync<ThreadResponse>(
    () =>
      selectedId
        ? api.get(`/messages/conversations/${selectedId}`)
        : Promise.resolve({ user: null as never, messages: [], unreadCount: 0 }),
    [selectedId]
  );
  const orders = useAsync<{ items: OrderOption[] }>(
    async () => {
      if (user?.role === 'ADMIN') {
        const result = await api.get<{ items: Array<{ id: string; orderNo: string; productName: string; status: string }> }>(
          '/orders?pageSize=100'
        );
        return {
          items: result.items.map((row) => ({ id: row.id, orderNo: row.orderNo, productName: row.productName, status: row.status }))
        };
      }
      const result = await api.get<{ items: Array<{ id: string; order_no: string; product_name: string; status: string }> }>(
        '/tablet/order-options'
      );
      return {
        items: result.items.map((row) => ({ id: row.id, orderNo: row.order_no, productName: row.product_name, status: row.status }))
      };
    },
    [user?.role]
  );

  const items = conversations.data?.items ?? [];
  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    if (!query) return items;
    return items.filter((item) =>
      `${item.user.displayName} ${item.user.departmentName ?? ''} ${ROLE_LABELS[item.user.role] ?? ''}`.toLowerCase().includes(query)
    );
  }, [items, keyword]);
  const activeUser = thread.data?.user ?? items.find((item) => item.user.id === selectedId)?.user ?? null;
  const totalUnread = items.reduce((sum, item) => sum + item.unreadCount, 0);

  useEffect(() => {
    if (!selectedId) return;
    const unread = thread.data?.unreadCount ?? 0;
    if (unread <= 0) return;
    let cancelled = false;
    void api
      .post(`/messages/conversations/${selectedId}/read`, {})
      .then(() => {
        if (cancelled) return;
        conversations.reload();
        window.dispatchEvent(new Event('messages:changed'));
      })
      .catch(() => {
        // 标记已读失败不阻断聊天。
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, thread.data?.unreadCount]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'end' });
  }, [thread.data?.messages.length, selectedId]);

  const selectConversation = (id: string) => {
    setSelectedId(id);
    setMobileThread(true);
    setError(null);
    setUnknown(false);
    setComposerOpen(false);
    setBody('');
    setOrderId('');
  };

  const send = async () => {
    if (!selectedId) return;
    setError(null);
    setUnknown(false);
    if (body.trim().length < 2) return setError('请至少填写 2 个字符的消息内容');
    setSubmitting(true);
    try {
      await api.post<{ id: string }>('/messages', { recipientId: selectedId, orderId: orderId || null, body: body.trim() }, key);
      toast.success('消息已发送', activeUser ? `已通知 ${activeUser.displayName}` : undefined);
      setBody('');
      setOrderId('');
      setComposerOpen(false);
      renew();
      thread.reload();
      conversations.reload();
      window.dispatchEvent(new Event('messages:changed'));
    } catch (reason) {
      if (isUnknownResult(reason)) setUnknown(true);
      else setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  };

  const onComposerKey = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  const refreshAll = useCallback(() => {
    conversations.reload();
    if (selectedId) thread.reload();
  }, [conversations, selectedId, thread]);

  const groups = useMemo(() => {
    const result: Array<{ label: string; messages: MessageItem[] }> = [];
    for (const message of thread.data?.messages ?? []) {
      const label = dayLabel(message.createdAt);
      const last = result[result.length - 1];
      if (last && last.label === label) last.messages.push(message);
      else result.push({ label, messages: [message] });
    }
    return result;
  }, [thread.data?.messages]);

  if (conversations.loading && !conversations.data) {
    return (
      <div className="stack-lg">
        <LoadingState rows={6} />
      </div>
    );
  }
  if (conversations.error && !conversations.data) {
    return <ErrorState error={conversations.error} onRetry={conversations.reload} />;
  }

  return (
    <div className={`chat-page${mobileThread ? ' is-thread-open' : ''}`}>
      <section className="chat-list" aria-label="会话列表">
        <header className="chat-list-head">
          <div className="chat-list-title">
            <h1>内部消息</h1>
            <span className={`chat-unread-total${totalUnread ? ' has-unread' : ''}`}>
              {totalUnread ? `${totalUnread} 条未读` : '全部已读'}
            </span>
          </div>
          <div className="chat-list-actions">
            <button type="button" className="icon-button" onClick={refreshAll} aria-label="刷新会话" title="刷新">
              <RefreshCw size={15} />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={() => {
                setKeyword('');
                const first = items.find((item) => item.user.role !== 'ADMIN');
                if (first) selectConversation(first.user.id);
              }}
              aria-label="发起新会话"
              title="发起新会话"
            >
              <Plus size={16} />
            </button>
          </div>
        </header>

        <label className="chat-search">
          <Search size={15} />
          <input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="搜索同事 / 部门" aria-label="搜索会话" />
        </label>

        <div className="chat-conversations">
          {filtered.length === 0 ? (
            <p className="chat-empty-note">没有匹配的同事，试试其他关键词。</p>
          ) : (
            filtered.map((item) => {
              const last = item.lastMessage;
              const mine = last ? last.mine : false;
              return (
                <button
                  key={item.user.id}
                  type="button"
                  className={`chat-conversation${item.user.id === selectedId ? ' is-active' : ''}`}
                  onClick={() => selectConversation(item.user.id)}
                >
                  <span className={`chat-avatar tone-${ROLE_TONES[item.user.role] ?? 'slate'}`}>{avatarText(item.user.displayName)}</span>
                  <span className="chat-conversation-copy">
                    <span className="chat-conversation-top">
                      <strong>{item.user.displayName}</strong>
                      <time>{last ? listTime(last.createdAt) : ''}</time>
                    </span>
                    <span className="chat-conversation-bottom">
                      <small>
                        {last ? `${mine ? '我：' : ''}${last.body}` : '暂无消息'}
                      </small>
                      {item.unreadCount > 0 ? <i className="chat-unread-dot">{item.unreadCount > 9 ? '9+' : item.unreadCount}</i> : null}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
        <p className="chat-list-foot">
          <MessageSquare size={13} /> 消息只追加保存；进入会话即标记已读。
        </p>
      </section>

      <section className="chat-thread" aria-label="会话窗口">
        {activeUser ? (
          <>
            <header className="chat-thread-head">
              <button type="button" className="icon-button chat-back" onClick={() => setMobileThread(false)} aria-label="返回会话列表">
                <ArrowLeft size={17} />
              </button>
              <span className={`chat-avatar chat-avatar-sm tone-${ROLE_TONES[activeUser.role] ?? 'slate'}`}>
                {avatarText(activeUser.displayName)}
              </span>
              <div className="chat-thread-title">
                <strong>{activeUser.displayName}</strong>
                <span>
                  {ROLE_LABELS[activeUser.role] ?? activeUser.role}
                  {activeUser.departmentName ? ` · ${activeUser.departmentName}` : ''}
                </span>
              </div>
              <div className="chat-thread-tools">
                <button type="button" className="icon-button" onClick={() => void thread.reload()} aria-label="刷新会话" title="刷新">
                  <RefreshCw size={15} />
                </button>
              </div>
            </header>

            <div className="chat-messages">
              {thread.loading && !thread.data ? <p className="chat-empty-note">正在读取会话…</p> : null}
              {!thread.loading && (thread.data?.messages.length ?? 0) === 0 ? (
                <div className="chat-empty">
                  <span className="chat-empty-icon">
                    <MessageSquare size={22} />
                  </span>
                  <strong>还没有对话</strong>
                  <p>给 {activeUser.displayName} 发一条工作消息，例如交期、缺料或异常处理。</p>
                </div>
              ) : null}
              {groups.map((group) => (
                <div key={group.label} className="chat-day">
                  <span className="chat-day-label">{group.label}</span>
                  {group.messages.map((message) => {
                    const mine = message.sender.id === user?.id;
                    return (
                      <div key={message.id} className={`chat-bubble-row${mine ? ' is-mine' : ''}`}>
                        {!mine ? (
                          <span className={`chat-avatar chat-avatar-sm tone-${ROLE_TONES[message.sender.role] ?? 'slate'}`}>
                            {avatarText(message.sender.name)}
                          </span>
                        ) : null}
                        <div className="chat-bubble">
                          {message.order ? (
                            <button
                              type="button"
                              className="chat-order-chip"
                              onClick={() => navigate(`/admin/orders/${message.order!.id}`)}
                            >
                              <ShoppingBag size={12} /> {message.order.orderNo}
                            </button>
                          ) : null}
                          <p>{message.body}</p>
                          <span className="chat-bubble-meta">
                            {timeLabel(message.createdAt)}
                            {mine ? <CheckCheck size={13} className={message.read ? 'is-read' : ''} /> : null}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
              <div ref={threadEndRef} />
            </div>

            <form
              className="chat-composer"
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              {composerOpen ? (
                <div className="chat-composer-extra">
                  <label>
                    <span>关联订单（可选）</span>
                    <select value={orderId} onChange={(event) => setOrderId(event.target.value)}>
                      <option value="">不关联</option>
                      {(orders.data?.items ?? []).map((order) => (
                        <option key={order.id} value={order.id}>
                          {order.orderNo} · {order.productName}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}
              {unknown ? <p className="chat-composer-note">发送结果未知，请先刷新会话再确认，避免重复发送。</p> : null}
              {error ? <p className="field-error">{error}</p> : null}
              <div className="chat-composer-box">
                <button
                  type="button"
                  className={`icon-button${composerOpen ? ' is-active' : ''}`}
                  onClick={() => setComposerOpen((value) => !value)}
                  aria-label="关联订单"
                  title="关联订单"
                  disabled={submitting}
                >
                  <ShoppingBag size={16} />
                </button>
                <textarea
                  rows={1}
                  value={body}
                  maxLength={1000}
                  placeholder={`发给 ${activeUser.displayName}，Enter 发送`}
                  onChange={(event) => setBody(event.target.value)}
                  onKeyDown={onComposerKey}
                />
                <Button type="submit" loading={submitting} icon={<Send size={15} />} disabled={body.trim().length < 2}>
                  发送
                </Button>
              </div>
            </form>
          </>
        ) : (
          <div className="chat-empty is-large">
            <span className="chat-empty-icon">
              <MessageSquare size={26} />
            </span>
            <strong>选择一个同事开始对话</strong>
            <p>左侧是所有启用员工的会话入口；管理员可与任意岗位沟通，现场人员可与管理员及同事沟通。</p>
          </div>
        )}
      </section>
    </div>
  );
}