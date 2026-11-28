import http from 'node:http';
import {readMarks,readSelection} from '../web/text-marks.js';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateProfiles } from './profile-schema.mjs';
import { createProfiles } from './profiles.mjs';
import { migrateChat } from './chat-schema.mjs';
import { createChatFeatures } from './chat-features.mjs';
import { createOfflinePush } from './offline-push.mjs';
import { createConversationState } from './conversation-state.mjs';
import { historyDayRange } from '../web/history-paper.js';
import { createPrivateRooms } from './private-rooms.mjs';
import { createSamePage } from './same-page.mjs';
import { createSentenceChallenge } from './sentence-challenge.mjs';
import { deploymentConfig } from './deployment.mjs';
import { createAccountSecurity } from './account-security.mjs';
import { createHuaweiAccounts } from './huawei-accounts.mjs';
import { createLegal } from './legal.mjs';
import { startBackupRetention } from './backup-retention.mjs';
import { createSafety } from './safety.mjs';
import { createIdentityVerification } from './identity-verification.mjs';

const scrypt = promisify(scryptCallback);
export const VERSION = '0.2.30';
const MAX_TEXT = 4000;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };

class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
function fail(status, code, message) { throw new ApiError(status, code, message); }
function baseMessage(row) {
  return row && { id: row.id, conversationId: row.conversation_id, senderId: row.sender_id, clientMessageId: row.client_message_id, text: row.text, createdAt: row.created_at, sequence: row.seq };
}
function textField(value, label, min, max) {
  if (typeof value !== 'string' || value.length < min || value.length > max) fail(400, 'VALIDATION', `${label}长度应为 ${min}–${max} 个字符`);
  return value;
}
function nonblank(value, label, max) {
  textField(value, label, 1, max);
  if (!value.trim()) fail(400, 'VALIDATION', `${label}不能为空`);
  return value;
}
function clientIdOf(value) {
  const id = textField(value, '客户端标识', 1, 128);
  if (!/^[a-zA-Z0-9_.:-]+$/.test(id)) fail(400, 'VALIDATION', '客户端标识格式无效');
  return id;
}
const hashToken = token => createHash('sha256').update(token).digest('hex');
const pairKey = (a, b) => [a, b].sort().join(':');

/** HTTP/SSE app with sharp-backed media. Use dbPath=':memory:' for isolated tests. */
export async function createApp(options = {}) {
  const deployment = deploymentConfig(options.env ?? process.env);
  const dbPath = options.dbPath ?? resolve(process.env.DATA_DIR || process.env.CHAT_ING_DATA_DIR || 'data', 'chat-ing.sqlite');
  const webRoot = resolve(options.webRoot ?? fileURLToPath(new URL('../web', import.meta.url)));
  const presenceTtlMs = options.presenceTtlMs ?? 45_000;
  if (dbPath !== ':memory:') await mkdir(dirname(resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  const stopBackupRetention=dbPath!==':memory:'&&options.maintenance!==false?startBackupRetention(resolve(dirname(resolve(dbPath)),'backups')):()=>{};
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      nickname TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '✦', animations INTEGER NOT NULL DEFAULT 1,
      password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS friendships (
      pair_key TEXT PRIMARY KEY, low_id TEXT NOT NULL REFERENCES users(id), high_id TEXT NOT NULL REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS friend_requests (
      id TEXT PRIMARY KEY, from_id TEXT NOT NULL REFERENCES users(id), to_id TEXT NOT NULL REFERENCES users(id),
      pair_key TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','accepted','rejected')), created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS request_pending_pair ON friend_requests(pair_key) WHERE status='pending';
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK(type IN ('friend','room')), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','ended')),
      friend_key TEXT UNIQUE, invite_code TEXT UNIQUE, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS members (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id), joined_at TEXT NOT NULL,
      PRIMARY KEY(conversation_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS messages (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE,
      conversation_id TEXT NOT NULL REFERENCES conversations(id), sender_id TEXT NOT NULL REFERENCES users(id),
      client_message_id TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(sender_id,client_message_id)
    );
    CREATE INDEX IF NOT EXISTS messages_conversation_order ON messages(conversation_id,seq);
    CREATE INDEX IF NOT EXISTS messages_conversation_day ON messages(conversation_id,created_at,seq);
    CREATE INDEX IF NOT EXISTS members_user ON members(user_id,conversation_id);
  `);
  const socialMigration = await migrateProfiles(db, dbPath);
  await migrateChat(db, dbPath, { backupAlreadyMade: socialMigration.backedUp });
  const connections = new Map();
  // Revisions survive reconnects in memory; draft contents are erased on disconnect.
  const clientStates = new Map();
  const loginFailures = new Map();
  const bootId = randomUUID();
  let eventNumber = 0, draftOrder = 0, challengeVisitNumber = 0, closed = false;
  const now = () => new Date().toISOString();
  const query = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const run = (sql, ...params) => db.prepare(sql).run(...params);
  const transaction = fn => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const getUser = (id, viewer) => viewer ? social.userFor(id, viewer) : social.basicUser(id);
  let rooms, roomChat, samePage, sentenceChallenge, accountSecurity, huaweiAccounts, safety, identity;
  const memberIds = id => rooms?.isRoom(id) ? rooms.members(id) : all('SELECT user_id FROM members WHERE conversation_id=?', id).map(x => x.user_id);
  const communicationAllowed=(a,b)=> (safety?.allowed(a,b)??true) && identity?.verified(a)!==false && identity?.verified(b)!==false;
  function requireCommunication(id,userId){
    requireConversation(id,userId);
    safety?.requireActive(userId);
    for(const other of memberIds(id))if(other!==userId){safety?.requirePair(userId,other);if(!communicationAllowed(userId,other))fail(403,'PEER_IDENTITY_REQUIRED','对方暂未完成通信身份核验');}
  }
  function requireConversation(id, userId) {
    if (rooms?.isRoom(id)) return rooms.requireRoom(id, userId);
    const row = query('SELECT c.* FROM conversations c JOIN members m ON m.conversation_id=c.id WHERE c.id=? AND m.user_id=?', id, userId);
    if (!row) fail(404, 'NOT_FOUND', '会话不存在或你无权访问');
    if (row.type === 'room') fail(410, 'ROOM_ENDED', '旧版房间已封存，不再提供聊天记录入口');
    return row;
  }
  function conversationOf(row, userId) {
    if (rooms?.isRoom(row.id)) return rooms.snapshot(row.id, userId);
    const peerRow = query('SELECT u.* FROM users u JOIN members m ON m.user_id=u.id WHERE m.conversation_id=? AND u.id<>?', row.id, userId);
    const last = query('SELECT * FROM messages WHERE conversation_id=? AND seq>? ORDER BY seq DESC LIMIT 1', row.id, listState.floor(row.id, userId));
    return { id: row.id, type: row.type, title: peerRow?.nickname ?? '等待对方加入', status: row.status,
      peer: peerRow ? {...getUser(peerRow.id,userId),writingStyle:chat.appearance(peerRow.id)} : null, peerOnline: peerRow && communicationAllowed(userId,peerRow.id) ? social.onlineFor(peerRow.id,userId) : false, inviteCode: row.status === 'active' ? row.invite_code : null,
      lastMessage: messageOf(last, userId) ?? null, createdAt: row.created_at, unreadCount: social.unreadCount(row.id, userId), ...listState.state(row.id, userId) };
  }
  function requestOf(row) {
    return { id: row.id, from: getUser(row.from_id), to: getUser(row.to_id), status: row.status, createdAt: row.created_at };
  }
  function sendEvent(connection, type, data) {
    if (connection.response.destroyed || connection.response.writableEnded) return;
    const communication=['message.created','draft.changed','chat.sticker-interaction','chat.live-reaction','paper.knock','chat.writing-style','challenge.changed'];
    if(communication.includes(type)){
      const sender=data.userId??data.message?.senderId;
      if(!safety?.active(connection.userId)||identity?.verified(connection.userId)===false)return;
      if(sender && sender!==connection.userId && !communicationAllowed(sender,connection.userId))return;
    }
    if (connection.response.writableLength > 1024 * 1024) { connection.response.destroy(); return; }
    const eventId = `${bootId}:${++eventNumber}`;
    connection.response.write(`id: ${eventId}\ndata: ${JSON.stringify({ type, data, eventId })}\n\n`);
  }
  function notifyUsers(ids, type = 'state.changed', data = {}) {
    const wanted = new Set(ids);
    for (const connection of connections.values()) if (wanted.has(connection.userId)) sendEvent(connection, type, data);
  }
  function messageOf(row, viewerId) {
    const message = baseMessage(row);
    if (message && row.reference_json) message.reference = social.resolveReference(row.reference_json, viewerId ?? row.sender_id);
    return message ? (rooms?.isRoom(row.conversation_id) ? roomChat : chat).enrich(row, message, viewerId ?? row.sender_id) : message;
  }
  function liveConnections(id, userId) {
    return [...connections.values()].filter(c => (!id || c.conversationId === id) && c.view === 'live' && Date.now() - c.presenceAt <= presenceTtlMs && (!userId || c.userId === userId) && safety?.active(c.userId)!==false && identity?.verified(c.userId)!==false);
  }
  function presenceFor(id, userId) {
    const ids = memberIds(id);
    if(ids.some(other=>other!==userId&&!communicationAllowed(userId,other)))return {peerPresent:false,bothPresent:false,peerSharing:false,peerChallengeVisit:''};
    const live = liveConnections(id);
    const mine = live.some(connection => connection.userId === userId);
    const peers = live.filter(connection => connection.userId !== userId && ids.includes(connection.userId));
    const active = rooms?.isRoom(id) ? rooms.active(id) : query('SELECT status FROM conversations WHERE id=?', id)?.status === 'active';
    return { peerPresent: active && peers.length > 0, bothPresent: active && mine && peers.length > 0,
      peerSharing: active && peers.some(connection => connection.shareDraft !== false),
      peerChallengeVisit: active && mine ? peers.find(connection => connection.challengeVisit)?.challengeVisit ?? '' : '' };
  }
  function publishPresence(id) {
    if (!id) return;
    const members = new Set(memberIds(id));
    for (const connection of connections.values()) {
      if (!members.has(connection.userId)) continue;
      const presence = presenceFor(id, connection.userId);
      if (connection.conversationId !== id || connection.view !== 'live') presence.peerChallengeVisit = '';
      sendEvent(connection, 'presence.changed', { conversationId: id, ...presence });
    }
  }
  function visibleDraft(id, userId) {
    return liveConnections(id, userId).filter(c => c.shareDraft !== false).map(c => ({ connection: c, draft: c.state.drafts.get(id) }))
      .filter(x => x.draft && x.draft.text !== null).sort((a, b) => b.draft.order - a.draft.order)[0];
  }
  function publishDraft(id, userId) {
    const visible = visibleDraft(id, userId);
    for (const other of liveConnections(id)) {
      if (other.userId === userId) continue;
      if (visible && presenceFor(id, userId).bothPresent) {
        sendEvent(other, 'draft.changed', { conversationId: id, userId, text: visible.draft.text, textMarks:visible.draft.textMarks, selection:visible.draft.selection, writingStyle:chat.appearance(userId), revision: visible.draft.revision, clientId: visible.connection.clientId });
      } else sendEvent(other, 'draft.cleared', { conversationId: id, userId });
    }
  }
  function leave(connection) {
    const previous = connection.conversationId;
    connection.view = 'away'; connection.conversationId = null;
    if (previous) { publishPresence(previous); publishDraft(previous, connection.userId); }
  }
  function removeConnection(connection) {
    const key = `${connection.userId}:${connection.clientId}`;
    if (connections.get(key) !== connection) return;
    const previous = connection.conversationId;
    connections.delete(key);
    for (const draft of connection.state.drafts.values()) draft.text = null;
    connection.state.lastSeen = Date.now();
    if (previous && !closed) { publishPresence(previous); publishDraft(previous, connection.userId); }
    if (!closed) social.notifyProfile(connection.userId);
  }
  function authenticate(request) {
    const match = /^Bearer ([a-zA-Z0-9_-]{32,256})$/.exec(request.headers.authorization ?? '');
    if (!match) fail(401, 'UNAUTHORIZED', '请先登录');
    const tokenHash = hashToken(match[1]);
    const session = query('SELECT * FROM sessions WHERE token_hash=? AND expires_at>?', tokenHash, Date.now());
    if (!session || accountSecurity?.closed(session.user_id)) fail(401, 'UNAUTHORIZED', '登录已失效，请重新登录');
    legal?.requireConsent(request,session.user_id);
    identity?.requireVerified(request,session.user_id);
    safety?.requireRequest(request,session.user_id);
    return { userId: session.user_id, tokenHash };
  }
  function newSession(userId, request, consent) {
    legal?.record(userId,consent);
    const token = randomBytes(32).toString('base64url');
    run('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)', hashToken(token), userId, Date.now() + SESSION_MS);
    accountSecurity.recordLogin(userId,hashToken(token),request);
    return { token, user: getUser(userId,userId) };
  }
  async function readBody(request) {
    if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) fail(415, 'CONTENT_TYPE', '请发送 JSON 数据');
    let size = 0, chunks = [];
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 64 * 1024) { request.resume(); fail(413, 'BODY_TOO_LARGE', '请求内容过大'); }
      chunks.push(chunk);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400, 'INVALID_JSON', 'JSON 格式无效'); }
    if (!body || Array.isArray(body) || typeof body !== 'object') fail(400, 'INVALID_JSON', '请求应为 JSON 对象');
    // Streaming a body may overlap logout or session expiry. Authenticate again before mutation.
    if (request.headers.authorization) authenticate(request);
    return body;
  }
  const headers = { 'Access-Control-Allow-Origin': deployment.production ? deployment.publicOrigin : '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Typair-Client', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  const listState = createConversationState({ db, query, all, run, transaction, fail, readBody, requireConversation, notifyUsers, ok });
  const social = createProfiles({ db, query, all, run, transaction, fail, readBody, ok, headers, listState,
    notifyUsers, requireConversation, conversationOf, messageOf,
    isOnline: id => [...connections.values()].some(c => c.userId === id), authenticate });
  const chat = createChatFeatures({ db, query, all, run, transaction, fail, readBody, ok, headers, listState,
    notifyUsers, requireConversation, memberIds, messageOf, authenticate, liveConnections, presenceFor, sendEvent });
  const push = createOfflinePush({ db, query, all, run, fail, readBody, ok, getUser, listState, communicationAllowed }, options);
  function clearRoom(id) {
    samePage?.forgetRoom(id);
    sentenceChallenge?.forget(id);
    for (const state of clientStates.values()) state.drafts.delete(id);
    for (const connection of connections.values()) if (connection.conversationId === id) { connection.conversationId = null; connection.view = 'away'; }
    roomChat?.forget(id);
  }
  rooms = createPrivateRooms({ db, query, fail, readBody, ok, notifyUsers, clearRoom, messageOf, appearance: chat.appearance,
    requirePair:(a,b)=>{safety?.requirePair(a,b);if(!communicationAllowed(a,b))fail(403,'PEER_IDENTITY_REQUIRED','对方暂不能开通通信');} }, options);
  roomChat = createChatFeatures({ ...rooms, ephemeral: true, fail, readBody, ok, headers,
    notifyUsers, requireConversation, memberIds, messageOf, authenticate, liveConnections, presenceFor, sendEvent });
  samePage = createSamePage({ db, query, all, run, fail, readBody, ok, requireConversation, memberIds,
    notifyUsers, liveConnections, presenceFor, sendEvent, getUser, requireCommunication, isClosed: id => accountSecurity?.closed(id) }, options);
  sentenceChallenge = createSentenceChallenge({ db, query, run, transaction, isRoom:id=>rooms.isRoom(id), authenticate, requireCommunication, memberIds, liveConnections, sendEvent, communicationAllowed, readBody, fail, ok });
  const revokeAccount = userId => {
      rooms.endForUser(userId);
      for (const connection of [...connections.values()]) if(connection.userId===userId){removeConnection(connection);connection.response.end();}
      for (const [key,state] of clientStates) if(!query('SELECT 1 FROM sessions WHERE token_hash=?',state.tokenHash)) clientStates.delete(key);
    };
  const legal=createLegal({db,query,run,fail,readBody,ok,revoke:revokeAccount},{enforced:deployment.production||options.enforceCompliance===true});
  accountSecurity = createAccountSecurity({db,query,all,run,transaction,fail,readBody,ok,authenticate,
    revoke:revokeAccount,changed: userId => social.notifyProfile(userId),huaweiStatus:id=>huaweiAccounts.status(id),onClose:id=>{identity?.remove(id);safety?.remove(id);sentenceChallenge.removeAccount(id);}});
  huaweiAccounts = createHuaweiAccounts({db,query,run,transaction,fail,readBody,ok,authenticate,newSession,
    revoke:revokeAccount,verifyPassword:accountSecurity.verifyPassword,isClosed:accountSecurity.closed},
    {clientId:(options.env??process.env).HUAWEI_ACCOUNT_CLIENT_ID,...options.huaweiAccount});
  identity=createIdentityVerification({db,query,all,run,transaction,fail,readBody,ok,authenticate,revoke:revokeAccount},
    {enforced:deployment.production||options.enforceIdentity===true,env:options.env??process.env,...options.identityVerification});
  function refreshSafety({userId,targetUserId}={}){
    const ids=new Set([userId,targetUserId].filter(Boolean));
    if(!userId)for(const row of all("SELECT user_id FROM safety_accounts WHERE state<>'active'"))ids.add(row.user_id);
    for(const id of ids)if(!safety.active(id))rooms.endForUser(id);
    if(userId && targetUserId && safety.blocked(userId,targetUserId))rooms.endPair(userId,targetUserId);
    sentenceChallenge.sweep();
    push.cancelDisallowed();
    for(const state of clientStates.values())for(const [conversationId,draft] of state.drafts){
      const owner=[...connections.values()].find(c=>c.state===state)?.userId;
      if(owner && (!safety.active(owner)||memberIds(conversationId).some(other=>other!==owner&&!communicationAllowed(owner,other))))draft.text=null;
    }
    for(const connection of connections.values()){
      const id=connection.conversationId;
      if(!safety.active(connection.userId) || identity.verified(connection.userId)===false || id&&memberIds(id).some(other=>other!==connection.userId&&!communicationAllowed(connection.userId,other))){
        for(const draft of connection.state.drafts.values())draft.text=null;
        if(id)for(const member of memberIds(id))sendEvent(connection,'draft.cleared',{conversationId:id,userId:member});
        leave(connection);
      }
    }
    if(ids.size)notifyUsers([...ids],'safety.changed');
  }
  safety=createSafety({db,fail,readBody,ok,getUser,requireConversation,memberIds,listState,requireCommunication,onChange:refreshSafety},options);
  // Observe operator CLI changes from a second database connection without a restart.
  let safetyDataVersion=query('PRAGMA data_version').data_version;
  function syncSafety(){const value=query('PRAGMA data_version').data_version;if(value!==safetyDataVersion){safetyDataVersion=value;refreshSafety();}}
  const safetyWatch=setInterval(syncSafety,250);safetyWatch.unref();
  function json(response, status, payload) {
    response.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(payload));
  }
  function ok(response, data, status = 200) { json(response, status, { data }); }
  async function conversationRoute(request, response, url, userId, auth, storage) {
    const { query, all, run, transaction, chat, listState } = storage;
    const path = url.pathname, method = request.method;
    const match = /^\/api\/conversations\/([^/]+)(?:\/(messages|draft|end))?$/.exec(path);
    if (match) {
      const id = match[1], sub = match[2], row = requireConversation(id, userId), floor = listState.floor(id, userId);
      if (method === 'GET' && !sub) {
        const lastMessages = all('SELECT m.* FROM messages m WHERE conversation_id=? AND m.seq>? AND NOT EXISTS (SELECT 1 FROM messages newer WHERE newer.conversation_id=m.conversation_id AND newer.sender_id=m.sender_id AND newer.seq>m.seq) ORDER BY seq', id, floor).map(m => messageOf(m, userId));
        return ok(response, { conversation: conversationOf(row, userId), lastMessages });
      }
      if (method === 'GET' && sub === 'messages') {
        const limitInput = url.searchParams.get('limit') ?? '50';
        const limit = Number(limitInput);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, 'VALIDATION', '每页记录数量应为 1–100');
        const directions = ['before', 'after', 'around', 'day'].filter(key => url.searchParams.has(key));
        if (directions.length > 1) fail(400, 'VALIDATION', '历史记录只能选择一种分页方向');
        let direction = directions[0];
        let cursor;
        if (direction === 'day') {
          const range=historyDayRange(url.searchParams.get('day'));
          if(!range) fail(400,'VALIDATION','请选择有效的聊天日期');
          cursor=query('SELECT * FROM messages WHERE conversation_id=? AND seq>? AND created_at>=? AND created_at<? ORDER BY seq LIMIT 1',id,floor,range.start,range.end);
          if(!cursor) fail(404,'DAY_EMPTY','这一天还没有可见的聊天记录');
          direction='around';
        } else if (direction) {
          cursor = query('SELECT * FROM messages WHERE id=? AND conversation_id=?', url.searchParams.get(direction), id);
          if (!listState.visible(cursor, userId)) fail(400, 'CURSOR_INVALID', '历史记录游标无效');
        }
        if (direction === 'around') {
          const older = all('SELECT * FROM messages WHERE conversation_id=? AND seq>? AND seq<? ORDER BY seq DESC LIMIT ?', id, floor, cursor.seq, limit);
          const newer = all('SELECT * FROM messages WHERE conversation_id=? AND seq>? ORDER BY seq LIMIT ?', id, cursor.seq, limit);
          let olderCount = Math.min(older.length, Math.floor((limit - 1) / 2));
          const newerCount = Math.min(newer.length, limit - 1 - olderCount);
          olderCount = Math.min(older.length, limit - 1 - newerCount);
          const rows = [...older.slice(0, olderCount).reverse(), cursor, ...newer.slice(0, newerCount)];
          return ok(response, { messages: rows.map(m => messageOf(m, userId)), hasMore: older.length > olderCount, hasNewer: newer.length > newerCount, targetMessageId: cursor.id });
        }
        if (direction === 'after') {
          const rows = all('SELECT * FROM messages WHERE conversation_id=? AND seq>? ORDER BY seq LIMIT ?', id, Math.max(cursor.seq, floor), limit + 1);
          return ok(response, { messages: rows.slice(0, limit).map(m => messageOf(m, userId)), hasMore: true, hasNewer: rows.length > limit, targetMessageId: null });
        }
        const before = cursor?.seq ?? Number.MAX_SAFE_INTEGER;
        const rows = all('SELECT * FROM messages WHERE conversation_id=? AND seq>? AND seq<? ORDER BY seq DESC LIMIT ?', id, floor, before, limit + 1);
        return ok(response, { messages: rows.slice(0, limit).reverse().map(m => messageOf(m, userId)), hasMore: rows.length > limit, hasNewer: Boolean(cursor), targetMessageId: null });
      }
      if (method === 'POST' && sub === 'messages') {
        const body = await readBody(request), text = textField(body.text ?? '', '消息', 0, MAX_TEXT), clientMessageId = textField(body.clientMessageId, '消息标识', 1, 128);
        const content = chat.submittedContent(body);
        if (!text.trim() && content.kind === 'text') fail(400, 'VALIDATION', '消息不能为空');
        const submittedReference = body.reference === undefined ? '' : JSON.stringify({ type: body.reference?.type, id: body.reference?.id, ...(body.reference?.itemId !== undefined ? { itemId: body.reference.itemId } : {}) });
        let fenceClientId;
        if (body.clientId !== undefined || body.draftRevision !== undefined) {
          fenceClientId = clientIdOf(body.clientId);
          if (!Number.isSafeInteger(body.draftRevision) || body.draftRevision < 0) fail(400, 'VALIDATION', '发送草稿版本无效');
        }
        const confirmed = message => fenceClientId ? { ...message, draftFence: { clientId: fenceClientId, revision: body.draftRevision } } : message;
        const existing = query('SELECT * FROM messages WHERE sender_id=? AND client_message_id=?', userId, clientMessageId);
        if (existing) {
          if (existing.conversation_id !== id || existing.text !== text || existing.reference_json !== submittedReference || JSON.stringify(chat.contentOf(existing)) !== JSON.stringify(content)) fail(409, 'IDEMPOTENCY_CONFLICT', '消息标识已用于其他内容，请使用新的消息标识');
          if (!listState.visible(existing, userId)) fail(409, 'MESSAGE_REMOVED', '这条消息已从你的聊天记录移除');
          return ok(response, confirmed(messageOf(existing, userId)));
        }
        // Body streaming is asynchronous: re-read status after it completes, so a
        // request begun before the room ended cannot commit afterwards.
        if (requireConversation(id, userId).status !== 'active') fail(409, 'ROOM_ENDED', '房间已结束，不能继续发送');
        if (rooms.isRoom(id) && body.reference !== undefined) fail(400, 'REFERENCE_INVALID', '临时房间不接收长期内容引用');
        if (rooms.isRoom(id)) rooms.quota(id);
        const reference = body.reference === undefined ? '' : JSON.stringify(social.validateReference(body.reference, userId, id));
        const messageId = randomUUID();
        transaction(() => {
          requireCommunication(id,userId);
          chat.validateNew(content, id, userId);
          run('INSERT INTO messages(id,conversation_id,sender_id,client_message_id,text,created_at,reference_json,content_json,effect) VALUES(?,?,?,?,?,?,?,?,?)', messageId, id, userId, clientMessageId, text, now(), reference, JSON.stringify(content), chat.effectFor(id, text));
          chat.bindMessage(content, messageId);
          if (!rooms.isRoom(id)) push.enqueue(messageId);
        });
        const messageRow = query('SELECT * FROM messages WHERE id=?', messageId), message = messageOf(messageRow, userId);
        for (const connection of connections.values()) if (connection.userId === userId && !content.placement) {
          const draft = connection.state.drafts.get(id);
          if (draft && (!fenceClientId || connection.clientId === fenceClientId && draft.revision <= body.draftRevision)) draft.text = null;
        }
        if (fenceClientId && !content.placement) {
          const key = `${userId}:${fenceClientId}`;
          let state = clientStates.get(key);
          if (!state || state.tokenHash !== auth.tokenHash) {
            state = { tokenHash: auth.tokenHash, presenceRevision: -1, drafts: new Map(), lastSeen: Date.now() };
            clientStates.set(key, state);
          }
          const previous = state.drafts.get(id);
          // A newer sentence may already be shared while this POST was in flight.
          if (!previous || previous.revision <= body.draftRevision) state.drafts.set(id, { text: null, revision: body.draftRevision, order: ++draftOrder });
        }
        const messageMembers = new Set(memberIds(id));
        for (const connection of connections.values()) if (messageMembers.has(connection.userId)) sendEvent(connection, 'message.created', { message: confirmed(messageOf(messageRow, connection.userId)) });
        notifyUsers(memberIds(id));
        return ok(response, confirmed(message), 201);
      }
      if (method === 'POST' && sub === 'draft') {
        const body = await readBody(request), clientId = clientIdOf(body.clientId), text = textField(body.text, '草稿', 0, MAX_TEXT);
        if (!Number.isSafeInteger(body.revision) || body.revision < 0) fail(400, 'VALIDATION', '草稿版本无效');
        if (requireConversation(id, userId).status !== 'active') fail(409, 'ROOM_ENDED', '房间已结束，不能继续输入');
        const connection = connections.get(`${userId}:${clientId}`);
        if (!connection || connection.tokenHash !== auth.tokenHash || connection.view !== 'live' || connection.conversationId !== id) fail(409, 'NOT_LIVE', '当前不在这个实时聊天页面');
        if (connection.shareDraft === false) fail(409, 'PRIVATE_DRAFT', '私密起草期间不会共享文字');
        const previous = connection.state.drafts.get(id);
        if (previous && body.revision <= previous.revision) return ok(response, { accepted: false, revision: previous.revision });
        let textMarks,selection;
        try {textMarks=readMarks(text,body.textMarks);selection=readSelection(text,body.selection);}
        catch {fail(400,'TEXT_MARKS_INVALID','文字标记或光标位置无效');}
        connection.state.drafts.set(id, { text, textMarks, selection, revision: body.revision, order: ++draftOrder });
        publishDraft(id, userId);
        return ok(response, { accepted: true, revision: body.revision });
      }
      if (method === 'POST' && sub === 'end') fail(400, 'NOT_ROOM', '好友会话不能作为临时房间结束');
    }
    return false;
  }
  async function route(request, response) {
    syncSafety();
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    const method = request.method;
    if (deployment.production && request.headers.origin && request.headers.origin !== deployment.publicOrigin) fail(403, 'ORIGIN', '请求来源未授权');
    if (deployment.production && path !== '/health' && request.headers['x-forwarded-proto'] !== 'https') fail(426, 'HTTPS_REQUIRED', '请通过正式 HTTPS 地址连接');
    if (method === 'OPTIONS') { response.writeHead(204, headers); response.end(); return; }
    if ((path === '/health' || path === '/api/health') && method === 'GET') return ok(response, { ok: true, name: 'chat-ing', version: VERSION, capabilities:{privateRooms:1,samePage:1,accountSecurity:1,sentenceChallenge:3,identityVerification:1} });
    if(await legal.publicRoute(request,response,url))return;
    if (!path.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD') fail(405, 'METHOD', '不支持的请求方法');
      let decoded;
      try { decoded = decodeURIComponent(path); } catch { fail(400, 'PATH', '路径无效'); }
      const file = resolve(webRoot, '.' + (decoded === '/' ? '/index.html' : decoded));
      if (file !== webRoot && !file.startsWith(webRoot + sep)) fail(403, 'PATH', '无权访问');
      let info;
      try { info = await stat(file); } catch { fail(404, 'NOT_FOUND', '页面不存在'); }
      if (!info.isFile()) fail(404, 'NOT_FOUND', '页面不存在');
      const contents = method === 'HEAD' ? null : await readFile(file);
      response.writeHead(200, { ...headers, 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      response.end(contents); return;
    }
    if (method === 'POST' && path === '/api/auth/register') {
      const body = await readBody(request);
      legal.validate(body.consent);
      const username = textField(body.username, '账号', 3, 32).trim().toLowerCase();
      if (!/^[a-z0-9_.-]{3,32}$/.test(username)) fail(400, 'VALIDATION', '账号请使用 3–32 位字母、数字、点、下划线或短横线');
      const password = textField(body.password, '密码', 8, 128);
      const nickname = nonblank(body.nickname ?? username, '昵称', 32).trim();
      if (query('SELECT id FROM users WHERE username=?', username)) fail(409, 'USERNAME_EXISTS', '这个账号已被使用');
      const salt = randomBytes(16).toString('hex');
      const hash = (await scrypt(password, salt, 64)).toString('hex');
      // Check again after async hashing: concurrent registrations cannot create duplicates.
      if (query('SELECT id FROM users WHERE username=?', username)) fail(409, 'USERNAME_EXISTS', '这个账号已被使用');
      const id = randomUUID();
      run('INSERT INTO users(id,username,nickname,password_hash,password_salt,created_at) VALUES(?,?,?,?,?,?)', id, username, nickname, hash, salt, now());
      return ok(response, newSession(id,request,body.consent), 201);
    }
    if (method === 'POST' && path === '/api/auth/login') {
      const body = await readBody(request);
      const username = textField(body.username, '账号', 3, 32).trim().toLowerCase();
      const password = textField(body.password, '密码', 1, 128);
      const throttleKey = `${request.socket.remoteAddress}:${username}`;
      const failure = loginFailures.get(throttleKey);
      if (failure && failure.count >= 15 && Date.now() - failure.time < 60_000) fail(429, 'TRY_LATER', '尝试次数较多，请一分钟后重试');
      const user = query('SELECT * FROM users WHERE username=?', username);
      const candidate = await scrypt(password, user?.password_salt ?? 'missing-account-fixed-salt', 64);
      if (!user || !timingSafeEqual(candidate, Buffer.from(user.password_hash, 'hex'))) {
        loginFailures.set(throttleKey, { count: failure && Date.now() - failure.time < 60_000 ? failure.count + 1 : 1, time: Date.now() });
        fail(401, 'LOGIN_FAILED', '账号或密码不正确');
      }
      loginFailures.delete(throttleKey);
      const current = query('SELECT password_hash,password_salt FROM users WHERE id=?',user.id);
      if(accountSecurity.closed(user.id) || current.password_hash!==user.password_hash || current.password_salt!==user.password_salt) fail(401,'LOGIN_FAILED','账号或密码已更新，请重新登录');
      return ok(response, newSession(user.id,request,body.consent));
    }
    if(await huaweiAccounts.route(request,response,url))return;
    const auth = authenticate(request);
    if(await legal.route(request,response,url,auth))return;
    if(await identity.route(request,response,url,auth))return;
    if(await safety.route(request,response,url,auth))return;
    if (await push.route(request, response, url, auth) !== false) return;
    if (await accountSecurity.route(request,response,url,auth)) return;
    if (await samePage.route(request, response, url, auth.userId)) return;
    if (await sentenceChallenge.route(request, response, url, auth)) return;
    const { userId } = auth;
    if (await rooms.route(request, response, url, userId)) return;
    const privateId = /^\/api\/conversations\/(room-[^/]+)/.exec(path)?.[1];
    const privateMedia = /^\/api\/chat\/media\/([^/]+)/.exec(path)?.[1];
    if (privateId || privateMedia && rooms.ownsMedia(privateMedia)) {
      if (await roomChat.route(request, response, url, userId, auth)) return;
    }
    if (await social.route(request, response, url, userId)) return;
    if (!privateId && await listState.route(request, response, url, userId)) return;
    if (!privateId && await chat.route(request, response, url, userId, auth)) return;
    if (method === 'GET' && path === '/api/events') {
      const clientId = clientIdOf(url.searchParams.get('clientId'));
      const key = `${userId}:${clientId}`;
      const old = connections.get(key);
      if (!old && connections.size >= 2048) fail(503, 'CONNECTION_LIMIT', '当前连接较多，请稍后重试');
      if (!old && [...connections.values()].filter(connection => connection.userId === userId).length >= 8) fail(429, 'DEVICE_LIMIT', '当前账号连接较多，请关闭不使用的页面后重试');
      if (old) { removeConnection(old); old.response.end(); }
      let state = clientStates.get(key);
      if (!state || state.tokenHash !== auth.tokenHash) { state = { tokenHash: auth.tokenHash, presenceRevision: -1, drafts: new Map(), lastSeen: Date.now() }; clientStates.set(key, state); }
      response.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      response.flushHeaders();
      const connection = { clientId, userId, tokenHash: auth.tokenHash, response, view: 'away', conversationId: null, presenceAt: 0, shareDraft: true, challengeVisit: '', state };
      connections.set(key, connection);
      response.on('close', () => removeConnection(connection));
      sendEvent(connection, 'connected', { clientId });
      social.notifyProfile(userId);
      return;
    }
    if (method === 'POST' && path === '/api/auth/logout') {
      rooms.endForUser(userId);
      run('DELETE FROM sessions WHERE token_hash=?', auth.tokenHash);
      for (const connection of [...connections.values()]) if (connection.tokenHash === auth.tokenHash) {
        removeConnection(connection); connection.response.end();
      }
      for (const [key, state] of clientStates) if (state.tokenHash === auth.tokenHash) clientStates.delete(key);
      return ok(response, { ok: true });
    }
    if (method === 'GET' && path === '/api/me') return ok(response, getUser(userId,userId));
    if ((method === 'PATCH' || method === 'POST') && path === '/api/me') {
      const body = await readBody(request), user = getUser(userId);
      const nickname = body.nickname === undefined ? user.nickname : nonblank(body.nickname, '昵称', 32).trim();
      const avatar = body.avatar === undefined ? user.avatar : nonblank(body.avatar, '头像', 16).trim();
      if (body.animations !== undefined && typeof body.animations !== 'boolean') fail(400, 'VALIDATION', '动画设置必须为布尔值');
      run('UPDATE users SET nickname=?,avatar=?,animations=? WHERE id=?', nickname, avatar, Number(body.animations ?? user.animations), userId);
      const affected = all('SELECT DISTINCT m2.user_id FROM members m1 JOIN members m2 ON m1.conversation_id=m2.conversation_id WHERE m1.user_id=?', userId).map(x => x.user_id);
      notifyUsers([userId, ...affected]);
      social.notifyProfile(userId);
      return ok(response, getUser(userId,userId));
    }
    if (method === 'GET' && path === '/api/bootstrap') {
      if(!identity.verified(userId)||!safety.active(userId))return ok(response,{user:getUser(userId,userId),friends:[],requests:{incoming:[],outgoing:[]},conversations:[],conversationStates:[],summary:{},samePage:{preferences:{inviteAlerts:false,knocksEnabled:false,knockHaptics:false},incoming:[],outgoing:[]}});
      const friends = all('SELECT u.* FROM users u JOIN friendships f ON (f.low_id=u.id OR f.high_id=u.id) WHERE (f.low_id=? OR f.high_id=?) AND u.id<>? ORDER BY u.nickname', userId, userId, userId).map(u => getUser(u.id,userId));
      const incoming = all("SELECT * FROM friend_requests WHERE to_id=? AND status='pending' ORDER BY created_at DESC", userId).map(requestOf);
      const outgoing = all("SELECT * FROM friend_requests WHERE from_id=? AND status='pending' ORDER BY created_at DESC", userId).map(requestOf);
      const conversations = all(`SELECT c.* FROM conversations c JOIN members m ON m.conversation_id=c.id WHERE m.user_id=? AND c.type='friend' ORDER BY COALESCE((SELECT MAX(seq) FROM messages WHERE conversation_id=c.id),0) DESC,c.created_at DESC`, userId).filter(c => !listState.state(c.id, userId).hidden).map(c => conversationOf(c, userId));
      return ok(response, { user: getUser(userId,userId), friends, requests: { incoming, outgoing }, conversations: [...rooms.list(userId), ...conversations], conversationStates: listState.forUser(userId), summary: social.summary(userId), samePage: samePage.snapshot(userId) });
    }
    if (method === 'GET' && path === '/api/users') {
      const search = (url.searchParams.get('query') ?? '').trim();
      if (search.length > 64) fail(400, 'VALIDATION', '搜索内容过长');
      if (!search) return ok(response, []);
      const pattern = `%${search.replace(/[!%_]/g, c => '!' + c)}%`;
      return ok(response, all("SELECT * FROM users WHERE id<>? AND NOT EXISTS(SELECT 1 FROM closed_accounts a WHERE a.user_id=users.id) AND (username LIKE ? ESCAPE '!' OR nickname LIKE ? ESCAPE '!') ORDER BY username LIMIT 20", userId, pattern, pattern).map(u => getUser(u.id)));
    }
    if (method === 'POST' && path === '/api/friends/requests') {
      const body = await readBody(request);
      const otherId = textField(body.userId, '用户标识', 1, 128);
      if (otherId === userId) fail(400, 'SELF', '不能添加自己为好友');
      if (!getUser(otherId) || accountSecurity.closed(otherId)) fail(404, 'USER_NOT_FOUND', '用户不存在');
      safety.requirePair(userId,otherId);if(!communicationAllowed(userId,otherId))fail(403,'PEER_IDENTITY_REQUIRED','对方暂未完成通信身份核验');
      const pair = pairKey(userId, otherId);
      if (query('SELECT 1 FROM friendships WHERE pair_key=?', pair)) fail(409, 'ALREADY_FRIENDS', '你们已经是好友了');
      let row = query("SELECT * FROM friend_requests WHERE pair_key=? AND status='pending'", pair);
      if (row && row.from_id !== userId) fail(409, 'REQUEST_RECEIVED', '对方已向你申请，请先处理收到的好友申请');
      if (!row) {
        const id = randomUUID();
        run("INSERT INTO friend_requests(id,from_id,to_id,pair_key,status,created_at) VALUES(?,?,?,?,'pending',?)", id, userId, otherId, pair, now());
        row = query('SELECT * FROM friend_requests WHERE id=?', id);
        notifyUsers([userId, otherId]);
      }
      return ok(response, requestOf(row));
    }
    let match = /^\/api\/friends\/requests\/([^/]+)\/(accept|reject)$/.exec(path);
    if (method === 'POST' && match) {
      await readBody(request);
      const row = query('SELECT * FROM friend_requests WHERE id=? AND to_id=?', match[1], userId);
      if (!row) fail(404, 'NOT_FOUND', '好友申请不存在');
      safety.requirePair(userId,row.from_id);if(!communicationAllowed(userId,row.from_id))fail(403,'PEER_IDENTITY_REQUIRED','对方暂未完成通信身份核验');
      const desired = match[2] === 'accept' ? 'accepted' : 'rejected';
      if (row.status === desired) return ok(response, { ok: true });
      if (row.status !== 'pending') fail(409, 'REQUEST_HANDLED', '这条申请已经处理过了');
      transaction(() => {
        run('UPDATE friend_requests SET status=? WHERE id=?', desired, row.id);
        if (desired === 'accepted') {
          const [low, high] = [row.from_id, row.to_id].sort();
          run('INSERT OR IGNORE INTO friendships(pair_key,low_id,high_id) VALUES(?,?,?)', row.pair_key, low, high);
          let conversation = query('SELECT * FROM conversations WHERE friend_key=?', row.pair_key);
          if (!conversation) {
            const id = randomUUID(), time = now();
            run("INSERT INTO conversations(id,type,friend_key,created_at) VALUES(?,'friend',?,?)", id, row.pair_key, time);
            run('INSERT INTO members VALUES(?,?,?)', id, low, time); run('INSERT INTO members VALUES(?,?,?)', id, high, time);
          }
        }
      });
      notifyUsers([row.from_id, row.to_id]);
      social.notifyProfile(row.from_id); social.notifyProfile(row.to_id);
      return ok(response, { ok: true });
    }
    if (method === 'POST' && path === '/api/conversations/friend') {
      const body = await readBody(request), otherId = textField(body.userId, '用户标识', 1, 128);
      if (!query('SELECT 1 FROM friendships WHERE pair_key=?', pairKey(userId, otherId))) fail(403, 'NOT_FRIENDS', '请先成为好友');
      const row = query('SELECT * FROM conversations WHERE friend_key=?', pairKey(userId, otherId));
      listState.read(row.id, userId);
      notifyUsers([userId]);
      return ok(response, conversationOf(row, userId));
    }
    if (method === 'POST' && path === '/api/presence') {
      const body = await readBody(request), clientId = clientIdOf(body.clientId);
      const connection = connections.get(`${userId}:${clientId}`);
      if (!connection || connection.tokenHash !== auth.tokenHash) fail(409, 'STREAM_REQUIRED', '实时连接尚未就绪，请重连后重试');
      if (!['live', 'history', 'away'].includes(body.view)) fail(400, 'VALIDATION', '页面状态无效');
      if (body.shareDraft !== undefined && typeof body.shareDraft !== 'boolean') fail(400, 'VALIDATION', '草稿共享状态无效');
      if (body.inChallenge !== undefined && typeof body.inChallenge !== 'boolean') fail(400, 'VALIDATION', '扩写页面状态无效');
      if (body.revision !== undefined && (!Number.isSafeInteger(body.revision) || body.revision < 0)) fail(400, 'VALIDATION', '页面状态版本无效');
      if (body.revision !== undefined && body.revision < connection.state.presenceRevision) {
        return ok(response, connection.conversationId ? presenceFor(connection.conversationId, userId) : { peerPresent: false, bothPresent: false });
      }
      if (body.conversationId !== null && typeof body.conversationId !== 'string') fail(400, 'VALIDATION', '会话标识无效');
      let id = body.conversationId;
      if (id) {
        const row = requireConversation(id, userId);
        if(body.view==='live')requireCommunication(id,userId);
        if (body.view !== 'away') rooms.renew(id, userId);
        if (row.status === 'ended' && body.view === 'live') id = null;
      }
      if (body.revision !== undefined) connection.state.presenceRevision = body.revision;
      const previous = connection.conversationId;
      connection.conversationId = body.view === 'away' ? null : id;
      connection.view = connection.conversationId ? body.view : 'away';
      if (connection.view === 'live' && body.inChallenge) {
        if (!connection.challengeVisit || previous !== connection.conversationId) connection.challengeVisit = `${bootId}:${++challengeVisitNumber}`;
      } else connection.challengeVisit = '';
      connection.shareDraft = !connection.challengeVisit && (body.shareDraft ?? true);
      if (!connection.shareDraft) for (const draft of connection.state.drafts.values()) draft.text = null;
      connection.presenceAt = Date.now();
      if (previous && previous !== connection.conversationId) { publishPresence(previous); publishDraft(previous, userId); }
      if (connection.conversationId) {
        publishPresence(connection.conversationId);
        for (const memberId of memberIds(connection.conversationId)) publishDraft(connection.conversationId, memberId);
      } else if (previous) { publishPresence(previous); publishDraft(previous, userId); }
      return ok(response, id ? { ...presenceFor(id, userId), ...(body.view !== 'away' ? rooms.renew(id, userId) : {}) } : { peerPresent: false, bothPresent: false });
    }
    const storage = rooms.isRoom(/^\/api\/conversations\/([^/]+)/.exec(path)?.[1]) ? { ...rooms, chat: roomChat } : { query, all, run, transaction, chat, listState };
    if (await conversationRoute(request, response, url, userId, auth, storage) !== false) return;
    fail(404, 'NOT_FOUND', '接口不存在');
  }
  const server = http.createServer((request, response) => {
    route(request, response).catch(error => {
      if (response.headersSent) { response.destroy(); return; }
      if (error instanceof ApiError) return json(response, error.status, { error: { code: error.code, message: error.message } });
      // Never log request bodies, authorization headers, drafts, or message contents.
      options.onError?.(error);
      console.error('[chat-ing] request failed:', error.code ?? error.name);
      json(response, 500, { error: { code: 'INTERNAL', message: '服务暂时无法完成请求，请重试' } });
    });
  });
  server.requestTimeout = 30_000;
  const heartbeat = setInterval(() => {
    const time = Date.now();
    syncSafety();safety.sweep();
    samePage.sweep();
    sentenceChallenge.sweep();
    for (const connection of [...connections.values()]) {
      if (!query('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?', connection.tokenHash, time)) { removeConnection(connection); connection.response.end(); }
      else connection.response.write(': heartbeat\n\n');
    }
    for (const [key, state] of clientStates) if (!connections.has(key) && time - state.lastSeen > 60 * 60 * 1000) clientStates.delete(key);
    for (const [key, failure] of loginFailures) if (time - failure.time > 60_000) loginFailures.delete(key);
    run('DELETE FROM sessions WHERE expires_at<?', time);
  }, 15_000);
  heartbeat.unref();
  const presenceSweep = setInterval(() => {
    chat.sweep(); roomChat.sweep(); rooms.sweep();
    for (const connection of connections.values()) {
      if (connection.view !== 'away' && Date.now() - connection.presenceAt > presenceTtlMs) leave(connection);
    }
  }, Math.min(1000, Math.max(20, Math.floor(presenceTtlMs / 2))));
  presenceSweep.unref();
  return {
    server, db, push, safety,
    async listen(port = Number(process.env.PORT ?? 4317), host = process.env.HOST ?? '0.0.0.0') {
      await new Promise((resolveListen, reject) => { server.once('error', reject); server.listen(port, host, () => { server.off('error', reject); resolveListen(); }); });
      return server.address();
    },
    async close() {
      if (closed) return;
      closed = true; stopBackupRetention(); clearInterval(heartbeat); clearInterval(presenceSweep);clearInterval(safetyWatch);
      for (const connection of connections.values()) connection.response.end();
      connections.clear(); clientStates.clear();
      if (server.listening) await new Promise(resolveClose => { server.close(resolveClose); server.closeIdleConnections(); });
      await push.close(); rooms.close(); db.close();
    }
  };
}
