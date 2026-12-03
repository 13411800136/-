import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { LightMyRequestResponse } from 'fastify';
import { call, createTestEnv, key, login, masterIds, type TestEnv } from '../helpers.js';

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

interface ConversationItem {
  user: ConversationUser;
  lastMessage: ConversationLastMessage | null;
  unreadCount: number;
}

interface ConversationsPayload {
  items: ConversationItem[];
}

interface SerializedMessage {
  id: string;
  sender: { id: string; name: string; role: string };
  recipient: { id: string; name: string; role: string };
  order: { id: string; orderNo: string } | null;
  body: string;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

interface ThreadPayload {
  user: ConversationUser;
  messages: SerializedMessage[];
  unreadCount: number;
}

interface ReadPayload {
  updated: number;
  unreadCount: number;
}

interface UnreadPayload {
  unreadCount: number;
}

interface ErrorPayload {
  error: { code: string; message: string };
}

let env: TestEnv;
let adminCookie = '';
let logisticsCookie = '';
let qcCookie = '';
let packCookie = '';
let ids: ReturnType<typeof masterIds>;

before(async () => {
  env = await createTestEnv();
  adminCookie = await login(env.app, 'admin');
  logisticsCookie = await login(env.app, 'logistics');
  qcCookie = await login(env.app, 'qc');
  packCookie = await login(env.app, 'pack');
  ids = masterIds(env.db);
});

after(async () => {
  await env.close();
});

function payload<T>(response: LightMyRequestResponse): T {
  return (response.json() as { data: T }).data;
}

function errorPayload(response: LightMyRequestResponse): ErrorPayload {
  return response.json() as ErrorPayload;
}

function userId(username: string): string {
  const row = env.db.get<{ id: string }>('SELECT id FROM users WHERE username = ?', username);
  assert.ok(row, `种子用户不存在：${username}`);
  return row.id;
}

function itemFor(items: ConversationItem[], targetUserId: string): ConversationItem | undefined {
  return items.find((item) => item.user.id === targetUserId);
}

function expectItem(items: ConversationItem[], targetUserId: string): ConversationItem {
  const item = itemFor(items, targetUserId);
  assert.ok(item, `会话列表缺少员工：${targetUserId}`);
  return item;
}

function expectLastMessage(item: ConversationItem): ConversationLastMessage {
  assert.ok(item.lastMessage, `会话缺少最后一条消息：${item.user.id}`);
  return item.lastMessage;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function send(cookie: string, recipientId: string, body: string): Promise<string> {
  const response = await call(env.app, cookie, 'POST', '/messages', { recipientId, body }, key('conversation'));
  assert.equal(response.statusCode, 201, response.body);
  return payload<{ id: string }>(response).id;
}

async function getConversations(
  cookie: string
): Promise<ConversationsPayload> {
  const response = await call(env.app, cookie, 'GET', '/messages/conversations');
  assert.equal(response.statusCode, 200, response.body);
  return payload<ConversationsPayload>(response);
}

async function getThread(cookie: string, targetUserId: string): Promise<ThreadPayload> {
  const response = await call(env.app, cookie, 'GET', `/messages/conversations/${targetUserId}`);
  assert.equal(response.statusCode, 200, response.body);
  return payload<ThreadPayload>(response);
}

async function readConversation(cookie: string, targetUserId: string): Promise<LightMyRequestResponse> {
  return call(env.app, cookie, 'POST', `/messages/conversations/${targetUserId}/read`, {});
}

test('会话列表：包含所有其他启用员工，无消息同事 lastMessage 为 null', async () => {
  const adminId = userId('admin');
  const conversations = await getConversations(adminCookie);

  const activeOthers = env.db.all<{ id: string; display_name: string }>(
    'SELECT id, display_name FROM users WHERE active = 1 AND id <> ? ORDER BY display_name, id',
    adminId
  );
  assert.equal(conversations.items.length, activeOthers.length);
  assert.deepEqual(
    conversations.items.map((item) => item.user.id),
    activeOthers.map((row) => row.id)
  );
  // 没有任何消息时，按姓名字典序排列（SQLite 默认二进制序）。
  assert.deepEqual(
    conversations.items.map((item) => item.user.displayName),
    ['包装员 吴桐', '品控员 陈谨', '物流专员 林航', '生产一组 周成', '生产二组 赵磊']
  );
  for (const item of conversations.items) {
    assert.equal(item.lastMessage, null);
    assert.equal(item.unreadCount, 0);
    assert.equal(item.user.id === adminId, false);
  }

  const prodItem = expectItem(conversations.items, ids.productionUserId);
  assert.equal(prodItem.user.displayName, '生产一组 周成');
  assert.equal(prodItem.user.role, 'PRODUCTION');
  assert.equal(prodItem.user.departmentName, '生产一部');
  const adminItem = itemFor(conversations.items, adminId);
  assert.equal(adminItem, undefined);
});

test('发消息后双方会话摘要更新：方向、已读状态与未读计数正确', async () => {
  const adminId = userId('admin');
  const logisticsId = userId('logistics');
  const body = '外箱有人为破损，请确认是否换货。';
  const messageId = await send(logisticsCookie, adminId, body);

  // 收件人视角：对方发来、未读、未读数 1，且该会话排到最前。
  const adminConversations = await getConversations(adminCookie);
  const adminSide = expectItem(adminConversations.items, logisticsId);
  const adminLast = expectLastMessage(adminSide);
  assert.equal(adminLast.id, messageId);
  assert.equal(adminLast.body, body);
  assert.equal(adminLast.mine, false);
  assert.equal(adminLast.read, false);
  assert.ok(Number.isFinite(Date.parse(adminLast.createdAt)));
  assert.equal(adminSide.unreadCount, 1);
  assert.equal(adminConversations.items[0]?.user.id, logisticsId);
  assert.equal(itemFor(adminConversations.items, ids.productionUserId)?.lastMessage, null);

  // 发件人视角：自己发的、对方未读、自己未读数不变。
  const logisticsConversations = await getConversations(logisticsCookie);
  const logisticsSide = expectItem(logisticsConversations.items, adminId);
  const logisticsLast = expectLastMessage(logisticsSide);
  assert.equal(logisticsLast.id, messageId);
  assert.equal(logisticsLast.mine, true);
  assert.equal(logisticsLast.read, false);
  assert.equal(logisticsSide.unreadCount, 0);

  // 与 /messages/unread-count 保持一致。
  const unread = payload<UnreadPayload>(await call(env.app, adminCookie, 'GET', '/messages/unread-count'));
  assert.equal(unread.unreadCount, 1);
  const inbox = payload<{ unreadCount: number; items: SerializedMessage[] }>(
    await call(env.app, adminCookie, 'GET', '/messages/inbox')
  );
  assert.equal(inbox.unreadCount, 1);
  assert.equal(inbox.items[0]?.id, messageId);
});

test('双向会话：按 created_at 升序返回双方消息，不同会话之间不串数据', async () => {
  const adminId = userId('admin');
  const logisticsId = userId('logistics');
  const qcId = userId('qc');

  const beforeReply = await getThread(adminCookie, logisticsId);
  assert.equal(beforeReply.user.id, logisticsId);
  assert.equal(beforeReply.user.displayName, '物流专员 林航');
  assert.equal(beforeReply.user.role, 'LOGISTICS');
  assert.equal(beforeReply.user.departmentName, '物流部');
  assert.equal(beforeReply.messages.length, 1);
  assert.equal(beforeReply.unreadCount, 1);

  await sleep(5);
  const replyBody = '已确认按换货处理，请拍照留档。';
  const replyId = await send(adminCookie, logisticsId, replyBody);

  const thread = await getThread(adminCookie, logisticsId);
  assert.equal(thread.messages.length, 2);
  assert.equal(thread.messages[0]?.body, '外箱有人为破损，请确认是否换货。');
  assert.equal(thread.messages[1]?.body, replyBody);
  assert.equal(thread.messages[1]?.id, replyId);
  // serializeMessage 与现有接口保持一致：包含 sender/recipient/read/readAt 等。
  assert.deepEqual(Object.keys(thread.messages[0]!).sort(), [
    'body',
    'createdAt',
    'id',
    'order',
    'read',
    'readAt',
    'recipient',
    'sender'
  ]);
  assert.equal(thread.messages[0]?.order, null);
  assert.equal(thread.messages[0]?.read, false);
  assert.equal(thread.messages[0]?.readAt, null);
  assert.equal(thread.messages[0]?.sender.id, logisticsId);
  assert.equal(thread.messages[0]?.recipient.id, adminId);
  assert.equal(thread.messages[1]?.sender.id, adminId);
  assert.equal(thread.messages[0]?.sender.name, '物流专员 林航');
  const createdAt = thread.messages.map((message) => message.createdAt);
  assert.deepEqual([...createdAt].sort(), createdAt, '消息未按 created_at 升序');
  assert.equal(thread.unreadCount, 1);

  // 对方视角看到同一条线程。
  const logisticsThread = await getThread(logisticsCookie, adminId);
  assert.equal(logisticsThread.messages.length, 2);
  assert.equal(logisticsThread.messages[1]?.body, replyBody);
  assert.equal(logisticsThread.unreadCount, 1);

  // 第三人读取与物流的会话：为空，且绝不包含管理员与物流之间的消息。
  const qcThread = await getThread(qcCookie, logisticsId);
  assert.equal(qcThread.user.id, logisticsId);
  assert.equal(qcThread.messages.length, 0);
  assert.equal(qcThread.unreadCount, 0);
  const qcAdminThread = await getThread(qcCookie, adminId);
  assert.equal(qcAdminThread.messages.length, 0);
});

test('多发送人：会话按最后消息时间倒序，无消息同事按姓名，未读按人统计', async () => {
  const adminId = userId('admin');
  const qcId = userId('qc');
  const packId = userId('pack');

  await sleep(5);
  const packBody = '包装耗材库存偏低，请协调补货。';
  await send(packCookie, adminId, packBody);
  await sleep(5);
  const qcBody = '抽检发现 2 件划痕，请确认是否返工。';
  await send(qcCookie, adminId, qcBody);

  const conversations = await getConversations(adminCookie);
  // 有消息的按最新时间倒序：品控 > 包装 > 物流；无消息的按姓名排在后面。
  assert.deepEqual(
    conversations.items.map((item) => item.user.displayName),
    ['品控员 陈谨', '包装员 吴桐', '物流专员 林航', '生产一组 周成', '生产二组 赵磊']
  );

  const qcItem = expectItem(conversations.items, qcId);
  assert.equal(qcItem.unreadCount, 1);
  assert.equal(expectLastMessage(qcItem).body, qcBody);
  assert.equal(expectLastMessage(qcItem).mine, false);
  assert.equal(expectLastMessage(qcItem).read, false);

  const packItem = expectItem(conversations.items, packId);
  assert.equal(packItem.unreadCount, 1);
  assert.equal(expectLastMessage(packItem).body, packBody);

  // 与物流的最后一条是管理员自己的回复，但未读数仍统计对方发来的那条。
  const logisticsItem = expectItem(conversations.items, userId('logistics'));
  assert.equal(logisticsItem.unreadCount, 1);
  assert.equal(expectLastMessage(logisticsItem).mine, true);

  for (const emptyItem of conversations.items.filter((item) => item.lastMessage === null)) {
    assert.equal(emptyItem.unreadCount, 0);
  }
  const unread = payload<UnreadPayload>(await call(env.app, adminCookie, 'GET', '/messages/unread-count'));
  assert.equal(unread.unreadCount, 3);
});

test('会话已读：批量标记、幂等、未读数归零，且不会影响他人会话', async () => {
  const adminId = userId('admin');
  const logisticsId = userId('logistics');
  const qcId = userId('qc');
  const packId = userId('pack');

  // 非参与者调用“会话已读”只会作用于自己收到的消息：物流发给管理员的未读保持不变。
  const intruder = await readConversation(qcCookie, logisticsId);
  assert.equal(intruder.statusCode, 200, intruder.body);
  assert.deepEqual(payload<ReadPayload>(intruder), { updated: 0, unreadCount: 0 });
  const beforeRead = await getThread(adminCookie, logisticsId);
  assert.equal(beforeRead.unreadCount, 1);
  const logisticsMessage = env.db.get<{ read_at: string | null }>(
    'SELECT read_at FROM internal_messages WHERE sender_id = ? AND recipient_id = ? ORDER BY created_at ASC LIMIT 1',
    logisticsId,
    adminId
  );
  assert.ok(logisticsMessage);
  assert.equal(logisticsMessage.read_at, null);

  // 管理员读取与物流的会话：物流发来的 1 条未读被标记，重复调用幂等。
  const firstRead = await readConversation(adminCookie, logisticsId);
  assert.equal(firstRead.statusCode, 200, firstRead.body);
  assert.deepEqual(payload<ReadPayload>(firstRead), { updated: 1, unreadCount: 0 });
  const replay = await readConversation(adminCookie, logisticsId);
  assert.deepEqual(payload<ReadPayload>(replay), { updated: 0, unreadCount: 0 });

  const threadAfterRead = await getThread(adminCookie, logisticsId);
  assert.equal(threadAfterRead.unreadCount, 0);
  assert.equal(threadAfterRead.messages[0]?.read, true, '物流发来的消息应已读');
  assert.equal(threadAfterRead.messages[0]?.readAt !== null, true);
  assert.equal(threadAfterRead.messages[1]?.read, false, '自己的回复要等对方读');

  const listAfterRead = await getConversations(adminCookie);
  const logisticsItem = expectItem(listAfterRead.items, logisticsId);
  assert.equal(logisticsItem.unreadCount, 0);
  assert.equal(expectLastMessage(logisticsItem).mine, true);
  assert.equal(expectLastMessage(logisticsItem).read, false);
  // 其他会话未受影响。
  assert.equal(expectItem(listAfterRead.items, qcId).unreadCount, 1);
  assert.equal(expectItem(listAfterRead.items, packId).unreadCount, 1);
  const unreadAfterOne = payload<UnreadPayload>(await call(env.app, adminCookie, 'GET', '/messages/unread-count'));
  assert.equal(unreadAfterOne.unreadCount, 2);

  // 物流读取与管理员的会话后，管理员侧最后一条消息也变为已读。
  const logisticsRead = await readConversation(logisticsCookie, adminId);
  assert.deepEqual(payload<ReadPayload>(logisticsRead), { updated: 1, unreadCount: 0 });
  const listAfterCounterpart = await getConversations(adminCookie);
  assert.equal(expectItem(listAfterCounterpart.items, logisticsId).lastMessage?.read, true);

  // 逐个标记剩余会话已读，未读数归零。
  for (const targetUserId of [qcId, packId]) {
    const response = await readConversation(adminCookie, targetUserId);
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(payload<ReadPayload>(response).unreadCount, 0);
  }
  const finalUnread = payload<UnreadPayload>(await call(env.app, adminCookie, 'GET', '/messages/unread-count'));
  assert.equal(finalUnread.unreadCount, 0);
  const finalList = await getConversations(adminCookie);
  for (const item of finalList.items) assert.equal(item.unreadCount, 0);
});

test('会话接口：自己/不存在/停用目标校验与鉴权', async () => {
  const adminId = userId('admin');
  const logisticsId = userId('logistics');
  const packId = userId('pack');

  const selfThread = await call(env.app, adminCookie, 'GET', `/messages/conversations/${adminId}`);
  assert.equal(selfThread.statusCode, 400, selfThread.body);
  assert.equal(errorPayload(selfThread).error.code, 'VALIDATION_ERROR');

  const missingThread = await call(env.app, adminCookie, 'GET', '/messages/conversations/no-such-user');
  assert.equal(missingThread.statusCode, 404, missingThread.body);
  assert.equal(errorPayload(missingThread).error.message, '员工不存在');

  const missingRead = await readConversation(adminCookie, 'no-such-user');
  assert.equal(missingRead.statusCode, 404, missingRead.body);

  const selfRead = await readConversation(adminCookie, adminId);
  assert.equal(selfRead.statusCode, 400, selfRead.body);

  // 未登录不能访问会话接口。
  const anonymousList = await call(env.app, null, 'GET', '/messages/conversations');
  assert.equal(anonymousList.statusCode, 401, anonymousList.body);
  const anonymousThread = await call(env.app, null, 'GET', `/messages/conversations/${logisticsId}`);
  assert.equal(anonymousThread.statusCode, 401, anonymousThread.body);

  // 停用员工不再出现在列表中，也不能再建立会话。
  env.db.run('UPDATE users SET active = 0 WHERE id = ?', packId);
  try {
    const inactiveThread = await call(env.app, adminCookie, 'GET', `/messages/conversations/${packId}`);
    assert.equal(inactiveThread.statusCode, 404, inactiveThread.body);
    assert.equal(errorPayload(inactiveThread).error.message, '员工不存在');
    const inactiveRead = await readConversation(adminCookie, packId);
    assert.equal(inactiveRead.statusCode, 404, inactiveRead.body);
    const list = await getConversations(adminCookie);
    assert.equal(itemFor(list.items, packId), undefined);
  } finally {
    env.db.run('UPDATE users SET active = 1 WHERE id = ?', packId);
  }
});