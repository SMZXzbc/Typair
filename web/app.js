import {SamePageUI} from './same-page.js';
import {preservesSharedDraft,nextDraft} from './continuous-send.js';
import {presenceMode, presenceLabel, presenceSettings} from './account-presence.js';
import {DraftPump} from './writing-core.js';
import {rebaseMarks,textSelection,markedHTML} from './text-marks.js';
import {writingStyle,writingFamily} from './writing-core.js';
import {historyRows,historyDayLabel,historyClock} from './history-paper.js';
import { ChatNavigation, chatSwipeAction } from './chat-navigation.js';
import { HomeNavigation } from './home-navigation.js';
import { ConversationSwipe } from './conversation-swipe.js';
import { UnreadBadgeDrag } from './unread-badge-drag.js';
import { PageHistory } from './page-history.js';
import { ProfileUI } from './profiles.js';
import { MotionController } from './motion.js';
import { ChatUI, messageLabel, hasDraftContent } from './chat-ui.js';
import { SentenceChallenge } from './sentence-challenge.js';
const $ = (selector, node = document) => node.querySelector(selector);
const app = $('#app');
const modalRoot = $('#modal-root');
const namespace = new URLSearchParams(location.search).get('client') || 'single';
const tokenKey = `chat-ing:${namespace}:token`;
const homeTabs = [['chats', 'chat', '消息'], ['friends', 'people', '联系人']];
const validHomeTab = tab => homeTabs.some(([id]) => id === tab);
const settingsCategories = [
  ['status', 'user', '我的状态'], ['security', 'shield', '账号与安全']
];
const settingsCategory = id => settingsCategories.find(([key]) => key === id);
const onlineVisibilityOptions = [['public', '登录用户'], ['friends', '好友'], ['self', '仅自己']];
let releaseConfig={appFilingNumber:'',appFilingUrl:'https://beian.miit.gov.cn/'};
function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16); crypto.getRandomValues(bytes); bytes[6] = bytes[6] & 15 | 64; bytes[8] = bytes[8] & 63 | 128;
  const value = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${value.slice(0,8)}-${value.slice(8,12)}-${value.slice(12,16)}-${value.slice(16,20)}-${value.slice(20)}`;
}
const clientId = `web-${namespace}-${uuid()}`;
const state = {
  token: sessionStorage.getItem(tokenKey) || '', me: null, friends: [], requests: { incoming: [], outgoing: [] },
  conversations: [], tab: 'chats', settingsSection: '', view: 'home', active: null, authMode: 'login', connected: false,
  peerPresent: false, bothPresent: false, peerSharing: true, drafts: new Map(), peerDrafts: new Map(), latest: new Map(),
  messages: new Map(), hasMore: new Map(), historyMeta: new Map(), seenMessages: new Set(), endedConversations: new Set(), modal: null, search: '', contactSearch: '',
  loading: true, restoringSession: false, pageError: '', reconnecting: false, composing: false, authBusy: false
};
let streamController, reconnectTimer, heartbeatTimer, draftTimer, toastTimer, friendSearch;
let presenceRevision = Date.now(), presenceQueue = Promise.resolve(), authEpoch = 0;
let bootstrapRunning = false, bootstrapAgain = false, bootstrapOwner = 0;
let accountPresenceEpoch = 0;
let accountSettingRequest = null;
let onlineVisibilityRequest = null;
let pageHistory;
const swipes = new ConversationSwipe(app);
const unreadBadges = new UnreadBadgeDrag(app, markReadFromBadge);
let listMutationRevision = 0;
const clearVersions = new Map(), clearedSequences = new Map(), listActionKeys = new Map(), listBusy = new Set();
const homePositions = new Map();
let conversationOrigin = null;
let detailController;
const pendingRoomEnds = new Map();
const sentenceQueues = new Map(), parkedDrafts = new Map(), sentenceControllers = new Map();
let roomExpiryTimer, roomVerification = 0;
const isPrivateRoom = id => typeof id === 'string' && id.startsWith('room-');
async function requirePrivateRooms() {
  const health=await api('/health');
  if(health.capabilities?.privateRooms!==1)throw new Error('当前服务尚不支持退出后清除的房间，请重启本地服务后重试。');
}
function roomCover(covered, text = '正在确认房间状态…') {
  let cover = document.getElementById('room-privacy-cover');
  const enabled=covered && state.active?.type==='room';
  app.closest('.device').classList.toggle('room-covered',enabled);
  if (!enabled) { cover?.remove(); return; }
  if (!cover) {
    cover = document.createElement('div'); cover.id = 'room-privacy-cover'; cover.className = 'room-privacy-cover';
    cover.innerHTML = '<div><strong>本次房间已遮蔽</strong><p role="status"></p><button class="secondary" data-action="retry-room">重新连接</button><button class="text-btn" data-action="confirm-end">退出房间</button></div>';
    app.closest('.device').append(cover);
  }
  cover.querySelector('p').textContent = text;
}
function watchRoomExpiry() {
  clearTimeout(roomExpiryTimer);
  const activeRooms = state.conversations.filter(c => c.type === 'room' && c.expiresAt && !state.endedConversations.has(c.id));
  if (state.active?.type === 'room' && !activeRooms.some(c => c.id === state.active.id)) activeRooms.push(state.active);
  const deadline = Math.min(...activeRooms.map(c => c.expiresAt));
  if (!Number.isFinite(deadline)) return;
  roomExpiryTimer = setTimeout(() => {
    for (const c of activeRooms) if (c.expiresAt <= Date.now()) purgeRoom(c.id, '本次房间已到期，本机内容已清除。');
    watchRoomExpiry();
  }, Math.max(0, deadline - Date.now()));
}
function purgeRoom(id, notice = '') {
  clearSentences(id); state.endedConversations.add(id); ++listMutationRevision;
  const active = state.active?.id === id;
  const messages = [...(state.messages.get(id) || []), ...(state.latest.get(id)?.values() || [])];
  messages.forEach(m => state.seenMessages.delete(m.id));
  const draft = state.drafts.get(id); if (draft) chat.discardPreview(draft);
  for (const map of [state.drafts,state.peerDrafts,state.latest,state.messages,state.hasMore,state.historyMeta]) map.delete(id);
  historyRequests.set(id, (historyRequests.get(id) || 0) + 1);
  state.conversations = state.conversations.filter(c => c.id !== id);
  chat.forgetRoom(id); pageHistory?.forgetConversation(id);
  if (active) {
    detailController?.abort(); cancelDraftPublishing(); ++navigationRevision; ++roomVerification;
    closeModal(); chat.leave(); state.active = null; state.bothPresent = false; state.peerPresent = false;
    state.view = conversationOrigin?.view === 'social' ? 'social' : 'home'; conversationOrigin = null;
    roomCover(false); schedulePresence(); render();
    if (notice) toast(notice);
  } else if (state.view === 'home') render();
}
async function endPrivateRoom() {
  const id = state.active?.id, token = state.token;
  if (!isPrivateRoom(id)) return;
  pendingRoomEnds.set(id, token);
  purgeRoom(id, '本机内容已清除，正在结束房间…');
  await flushRoomEnds();
  watchRoomExpiry();
}
async function flushRoomEnds() {
  for (const [id, token] of pendingRoomEnds) {
    if (token !== state.token) { pendingRoomEnds.delete(id); continue; }
    try {
      await api(`/conversations/${id}/end`, {method:'POST',body:{},timeoutMs:2500,keepalive:true});
      if (pendingRoomEnds.get(id) !== token) continue;
      pendingRoomEnds.delete(id); toast('本次房间已结束。');
    } catch (error) {
      if (error.status === 401 || error.status === 410) pendingRoomEnds.delete(id);
      else toast('本机内容已清除；尚未收到服务端结束确认，房间将按有效期结束。');
    }
  }
}
async function verifyPrivateRoom() {
  const id = state.active?.id; if (!isPrivateRoom(id)) return;
  if (state.active.expiresAt <= Date.now()) { purgeRoom(id, '本次房间已到期，本机内容已清除。'); return; }
  const verification = ++roomVerification, epoch = authEpoch;
  roomCover(true); chat.cancelRecording(); chat.pauseAudio(); chat.closeModal(false); chat.viewer.close(false);
  try {
    const detail = await api(`/conversations/${id}`, {timeoutMs:3000});
    if (verification !== roomVerification || epoch !== authEpoch || state.active?.id !== id || document.hidden) return;
    state.active = reconcileConversation(detail.conversation); absorbLatest(id, detail.lastMessages);
    render(); await schedulePresence();
    if (verification === roomVerification && state.active?.id === id) roomCover(false);
    watchRoomExpiry();
  } catch (error) {
    if (verification !== roomVerification || epoch !== authEpoch || state.active?.id !== id) return;
    if ([401,404,410].includes(error.status)) purgeRoom(id, '本次房间已失效，本机内容已清除。');
    else roomCover(true, '暂时无法确认房间状态，内容保持遮蔽；到期后自动清除。');
  }
}
function rememberHome() { if (state.view === 'home') homePositions.set(state.tab, app.querySelector('.page-content')?.scrollTop || 0); }
let navigationRevision = 0, streamGeneration = 0, contentGeneration = 0;
const historyRequests = new Map();
const motion = new MotionController({ container: app.closest('.device'), enabled: () => true });
function animatePage() {
  swipes.sync();
  unreadBadges.sync();
  samePageUI.sync();
  if (state.me && ['home','live','history','social','settings'].includes(state.view)) pageHistory?.sync({view:state.view,tab:state.view==='home'?state.tab:'',settingsSection:state.view==='settings'?state.settingsSection:'',conversationId:['live','history'].includes(state.view)?state.active?.id||'':'',profileId:state.view==='social'?social.pageId:''});
  const key = state.restoringSession ? 'restoring' : !state.me ? `auth:${state.authMode}`
    : state.pageError ? 'error' : state.view === 'social' ? `social:${social.page}:${social.pageId}:${social.authorId}`
    : state.view === 'home' ? `home:${state.tab}` : state.view === 'settings' ? `settings:${state.settingsSection}` : `${state.view}:${state.active?.id || ''}`;
  const waitingForSocial = state.me && social.loading && state.view === 'social';
  motion.page(key, { ready: !state.restoringSession && !state.loading && !waitingForSocial });
}

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = escapeHtml;
const icons = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  chat: '<path d="M20 11.5a8 8 0 0 1-8 8H5l-3 2v-10a9 9 0 0 1 18 0Z"/><path d="M7 11h.01M11 11h.01M15 11h.01"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/>',
  settings: '<path d="m9 3-1 3-3 1-2 3 2 2-1 3 2 3 3-1 3 4 3-2 1-3 4-1 1-4-3-2V6l-4-1-2-3z"/><circle cx="12" cy="12" r="3.2"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  userplus: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M19 7v6M16 10h6"/>',
  room: '<rect x="4" y="4" width="16" height="16" rx="5"/><path d="M12 8v8M8 12h8"/>',
  key: '<circle cx="8" cy="9" r="5"/><path d="m12 13 8 8M16 17l3-3M18 19l3-3"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  send: '<path d="m21 3-7 18-4-7-7-4 18-7ZM10 14 21 3"/>',
  history: '<path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2"/>',
  gamepad: '<path d="M7.5 6.5h9a5 5 0 0 1 5 5v1.25a4 4 0 0 1-6.1 3.4l-1.2-.75H9.8l-1.2.75a4 4 0 0 1-6.1-3.4V11.5a5 5 0 0 1 5-5ZM6 11.5h4M8 9.5v4M15 13h.01M18 10h.01"/>',
  spark: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="m3 3 18 18M10.6 5.1 12 5c6.5 0 10 7 10 7a18.6 18.6 0 0 1-3.3 4.2M6.2 6.2A20 20 0 0 0 2 12s3.5 7 10 7a12 12 0 0 0 5.8-1.8M10 10a2.8 2.8 0 0 0 4 4"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14a4 4 0 0 0 8 0M8 9h.01M16 9h.01"/>',
  more: '<circle cx="5" cy="12" r=".7"/><circle cx="12" cy="12" r=".7"/><circle cx="19" cy="12" r=".7"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  logout: '<path d="M9 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M14 8l4 4-4 4M8 12h13"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14l-1 7 6-2"/>',
  camera: '<path d="M4 6h4l2-3h4l2 3h4v14H4Z"/><circle cx="12" cy="12" r="4"/>',
  shield: '<path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z"/><path d="m8 12 3 3 5-5"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v2"/>',
  sliders: '<path d="M4 6h9m4 0h3M4 12h3m4 0h9M4 18h9m4 0h3M13 3v6M7 9v6m10 0v6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  link: '<path d="m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M13 8l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0"/>',
  wifi: '<path d="M3 7a15 15 0 0 1 18 0M6 11a10 10 0 0 1 12 0M9 15a5 5 0 0 1 6 0M12 19h.01"/>',
  heart: '<path d="M20 5a5 5 0 0 0-8 1 5 5 0 0 0-8-1c-7 7 8 16 8 16S27 12 20 5Z"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.chat}</svg>`;
const avatar = (user, extra = '') => `<span class="avatar ${extra}" aria-hidden="true">${user?.avatarMediaId ? `<img class="private-image" data-media-id="${h(user.avatarMediaId)}" alt="${h(user.nickname || '')}的头像">` : h(user?.avatar || user?.nickname?.slice(0, 1) || '✦')}</span>`;
const friendAvatar = user => `<span class="friend-avatar" role="img" aria-label="${h(user?.nickname || '朋友')}的头像${user?.presence === 'online' ? '，在线' : user?.presence === 'dnd' ? '，勿扰' : ''}">${avatar(user)}${['online','dnd'].includes(user?.presence) ? `<i class="friend-presence is-${user.presence}" aria-hidden="true"></i>` : ''}</span>`;
const iconButton = (action, name, label, extra = '') => `<button type="button" class="icon-btn ${extra}" data-action="${action}" aria-label="${label}" title="${label}">${icon(name)}</button>`;
const timeLabel = date => date ? new Date(date).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
const listTime = date => {
  if (!date) return ''; const d = new Date(date);
  return d.toDateString() === new Date().toDateString() ? timeLabel(date) : d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
};
const apiError = error => error?.message || '操作没有完成，请稍后重试。';

async function api(path, options = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, options.timeoutMs || 15000);
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener('abort', abort, { once: true });
  const interrupted = () => new Error(timedOut ? '连接超时，请检查网络后重试。' : '操作已取消。');
  try {
    let response;
    try {
      response = await fetch(`/api${path}`, {
        ...options, signal: controller.signal,
        headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...options.headers },
        body: options.body === undefined ? undefined : JSON.stringify(options.body)
      });
    } catch {
      throw controller.signal.aborted ? interrupted() : new Error('无法连接本地服务，请确认服务已启动、网络正常。');
    }
    let result;
    try { result = await response.json(); }
    catch { throw controller.signal.aborted ? interrupted() : new Error(`服务响应异常（${response.status}），请确认本地服务正在运行。`); }
    if (!response.ok) {
      const error = new Error(result.error?.message || `请求失败（${response.status}）`);
      error.code = result.error?.code; error.status = response.status;
      throw error;
    }
    return result.data;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}

function toast(message) {
  const node = $('#toast'); node.textContent = message; node.hidden = false;
  motion.toast(node);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { node.hidden = true; }, 3600);
}

function connectionStatus() {
  return `<div class="connection-bar"><span class="connection-dot ${state.connected ? 'online' : ''}"></span><span data-connection-label data-connected="${state.connected}">${state.connected ? '实时连接已就绪' : '正在连接实时服务…'}</span></div>`;
}

function navigation() {
  const count = state.requests.incoming.length;
  return `<nav class="tabs" aria-label="主导航">${homeTabs.map(([tab, image, label]) => {
    const pending = tab === 'friends' ? count : 0;
    return `<button type="button" id="home-tab-${tab}" class="tab ${state.tab === tab ? 'active' : ''}" data-action="tab" data-tab="${tab}" aria-current="${state.tab === tab ? 'page' : 'false'}"${pending ? ` aria-label="${label}，${pending} 条待处理的好友申请"` : ''}><span class="tab-icon" aria-hidden="true">${icon(image)}${pending ? `<span class="tab-badge">${pending > 99 ? '99+' : pending}</span>` : ''}</span><span>${label}</span></button>`;
  }).join('')}</nav>`;
}

function emptyState(image, title, text, button = '') {
  return `<div class="empty-state"><div class="empty-illustration">${icon(image)}</div><h2>${title}</h2><p>${text}</p>${button}</div>`;
}

function render() {
  chat.route();
  if (state.restoringSession || (!state.me && state.token && state.pageError)) {
    app.innerHTML = state.pageError
      ? `<div class="error-state">${icon('wifi')}<h2>暂时没有连上</h2><p>${h(state.pageError)}</p><button class="primary" data-action="retry-session">重新连接</button></div>`
      : '<div class="loading-screen"><img class="brand-icon" src="/icon.svg" alt="Typair"><p>正在恢复你的交流空间…</p></div>';
    app.setAttribute('aria-busy', String(state.restoringSession)); animatePage();
    return;
  }
  if (state.me && !state.loading && !state.pageError && state.view === 'home' && state.tab === 'chats' && $('#chat-search')) {
    const list=$('#conversation-list');if(list)list.innerHTML=conversationRows();
    const top=$('.identity-topbar');if(top)top.outerHTML=identityHeader();
    const tabs=$('.tabs');if(tabs)tabs.outerHTML=navigation();social.hydrate(app);updateConnection();app.setAttribute('aria-busy','false');animatePage();return;
  }
  // Keep the real search input mounted, including during Chinese IME sessions
  // and asynchronous bootstrap notifications. Replacing it interrupts composition.
  if (state.me && !state.loading && !state.pageError && state.view === 'home' && state.tab === 'friends' && $('#contact-search')) {
    updateContactGroups();
    $('#friend-request-count').textContent = friendRequestSummary();
    const subtitle = $('.topbar .subheading');
    if (subtitle) subtitle.textContent = state.friends.length ? `${state.friends.length} 位愿意听你说话的人` : '让熟悉的人，再靠近一点';
    const tabs = $('.tabs'); if (tabs) tabs.outerHTML = navigation();
    app.setAttribute('aria-busy', 'false'); updateConnection(); social.hydrate(app); animatePage(); return;
  }
  const focus = document.activeElement;
  const activeId = focus?.id; const start = focus?.selectionStart; const end = focus?.selectionEnd;
  if (!state.me) renderAuth();
  else if (state.loading && !state.conversations.length) app.innerHTML = '<div class="loading-screen"><img class="brand-icon" src="/icon.svg" alt="Typair"><p>正在打开你的交流空间…</p></div>';
  else if (state.pageError) app.innerHTML = `<div class="error-state">${icon('wifi')}<h2>暂时没有连上</h2><p>${h(state.pageError)}</p><button class="primary" data-action="retry-bootstrap">重新连接</button></div>`;
  else if (state.view === 'live') renderLive();
  else if (state.view === 'history') renderHistory();
  else if (state.view === 'social') social.render();
  else if (state.view === 'settings') app.innerHTML = renderSettings();
  else renderHome();
  social.hydrate(app);
  app.setAttribute('aria-busy', 'false');
  animatePage();
  if (activeId && $(`#${activeId}`)) {
    const replacement = $(`#${activeId}`); replacement.focus({ preventScroll: true });
    if (typeof start === 'number' && replacement.setSelectionRange) { try { replacement.setSelectionRange(start, end); } catch {} }
  }
}

function renderAuth() {
  const register = state.authMode === 'register';
  const passwordField = (confirmation = false) => {
    const id = confirmation ? 'confirm-password' : 'password';
    const label = confirmation ? '确认密码' : '密码';
    return `<label class="auth-field"><span class="auth-label">${label}</span><span class="auth-input-wrap">
      <input class="auth-input" id="${id}" name="${confirmation ? 'confirmPassword' : 'password'}" aria-label="${label}" aria-describedby="auth-error" type="password" placeholder="${confirmation ? '再次输入' : register ? '至少 8 位' : '密码'}" required minlength="8" maxlength="128" autocomplete="${register ? 'new-password' : 'current-password'}" enterkeyhint="${register && !confirmation ? 'next' : 'go'}">
      <button type="button" class="auth-eye" data-action="toggle-auth-password" data-target="${id}" aria-label="显示${label}" aria-pressed="false" aria-controls="${id}">${icon('eye-off')}</button>
    </span></label>`;
  };
  app.innerHTML = `<section class="auth-page ${register ? 'auth-register' : 'auth-login'}" aria-label="${register ? '注册' : '登录'} Typair" tabindex="-1">
    <div class="auth-canvas">
      <header class="auth-toolbar">
      <div class="auth-brand"><img class="brand-wordmark" src="/assets/branding/typair-wordmark.svg" alt="Typair" width="498" height="176"></div>
      </header><div class="auth-body">
      <h1 class="auth-heading">${register ? '创建账号' : '欢迎回来'}</h1>
      <form id="auth-form" class="auth-form" aria-label="${register ? '注册' : '登录'}表单">
        <div class="auth-fields">
          <label class="auth-field"><span class="auth-label">账号</span><input class="auth-input" id="username" name="username" aria-label="账号" aria-describedby="auth-error" placeholder="${register ? '输入账号' : '输入你的账号'}" title="3–32 位字母、数字、下划线、点或短横线" required minlength="3" maxlength="32" pattern="(?:[A-Za-z0-9_.]|-){3,32}" autocapitalize="none" spellcheck="false" autocomplete="username" enterkeyhint="next"></label>
          ${register ? '<label class="auth-field"><span class="auth-label">昵称</span><input class="auth-input" id="nickname" name="nickname" aria-label="昵称" aria-describedby="auth-error" placeholder="怎么称呼你" maxlength="30" required autocomplete="nickname" enterkeyhint="next"></label>' : ''}
          ${passwordField()}
          ${register ? passwordField(true) : ''}
        </div>
        <div id="auth-error" class="inline-error auth-error" role="alert" aria-live="polite"></div>
        <button class="auth-submit" id="auth-submit" type="submit" aria-label="${register ? '创建账号' : '登录 Typair'}">${register ? '<span class="auth-submit-label">创建账号</span>' : icon('arrow')}<span class="auth-submit-working" aria-hidden="true">${register ? '正在创建' : ''}<span class="auth-quotes"><span></span><span></span></span></span></button>
      </form>
      <footer class="auth-footer"><span>${register ? '已有账号？' : '还没有账号？'}</span><button type="button" class="auth-mode-link" data-action="auth-mode" data-mode="${register ? 'login' : 'register'}">${register ? '登录' : '注册'}</button></footer>
      </div>
    </div>
  </section>`;
}

function renderHome() {
  app.innerHTML = (state.tab === 'friends' ? renderFriends() : renderChats()) + navigation();
  const scroll = app.querySelector('.page-content'); if (scroll) scroll.scrollTop = homePositions.get(state.tab) || 0;
}

function identityHeader(_caption, action = 'open-actions', actionIcon = 'plus', actionLabel = '开始新的聊天') {
  const menu = action === 'open-actions';
  const title = homeTabs.find(([id]) => id === state.tab)?.[2] || '消息';
  const plus = `<button type="button" class="icon-btn home-plus" data-action="${action}" aria-label="${actionLabel}"${menu ? ` aria-haspopup="menu" aria-expanded="${state.modal?.type === 'actions'}" aria-controls="home-actions-menu"` : ''}>${icon(actionIcon)}</button>`;
  return `<header class="topbar identity-topbar letter-topbar ${state.tab === 'chats' ? 'messages-header' : ''}"><div class="home-heading"><img class="home-wordmark" src="/assets/branding/typair-wordmark.svg" alt="Typair"><h1>${title}</h1></div><button class="my-identity" data-social-action="profile" data-id="${h(state.me.id)}" aria-label="查看我的个人主页">${avatar(state.me)}<strong class="identity-name">${h(state.me.nickname)}</strong><small><i class="connection-dot ${state.connected ? 'online' : ''} ${presenceMode(state.me) === 'invisible' ? 'invisible' : state.connected && presenceMode(state.me) === 'dnd' ? 'dnd' : ''}"></i><span data-connection-label data-connected="${state.connected}" role="status">${presenceLabel(state.me,state.connected)}</span></small></button>${plus}</header>`;
}

function renderSettings() {
  const category = settingsCategory(state.settingsSection);
  const [id, , title] = category || ['', '', '设置'];
  const backLabel = category ? '返回设置' : '返回我的主页';
  const header = `<header class="topbar settings-detail-header"><button type="button" id="settings-back" class="icon-btn" data-action="settings-back" aria-label="${backLabel}">${icon('back')}</button><h1>${title}</h1></header>`;
  if (!category) return header + `<section class="page-content settings-page settings-categories" aria-label="设置">
    ${settingsCategories.map(([id, image, title]) => `<button type="button" id="settings-category-${id}" class="settings-row settings-category" data-action="settings-section" data-section="${id}">
      ${icon(image)}<span>${title}</span>${id === 'status' ? `<span class="settings-current-status" data-mode="${presenceMode(state.me)}">${presenceLabel(state.me)}</span>` : ''}${icon('chevron')}
    </button>`).join('')}
    <button type="button" class="settings-row settings-category" data-action="same-page-inbox" aria-haspopup="dialog">${icon('sliders')}<span>互动设置</span>${icon('chevron')}</button>
    <button type="button" class="settings-about" data-action="about">关于 Typair</button>
  </section>`;
  return header + `<section class="page-content settings-page settings-detail" aria-label="${title}">${settingsDetail(id)}</section>`;
}

function settingsDetail(id) {
  if (id === 'status') {
    const visibility = onlineVisibilityRequest?.value ?? social.ownProfile?.visibility?.online;
    return presenceSettings(state.me) + `<label class="settings-row"><span>在线状态谁可见</span><select id="settings-online-visibility"${!visibility || onlineVisibilityRequest ? ' disabled' : ''}>
      ${visibility ? onlineVisibilityOptions.map(([value,label]) => `<option value="${value}"${value === visibility ? ' selected' : ''}>${label}</option>`).join('') : '<option>读取中</option>'}
    </select></label>`;
  }
  return `<button type="button" class="settings-row settings-link" data-action="change-password">修改密码</button>
    <button type="button" class="settings-row settings-link" data-action="blocked-users">拉黑名单</button>
    <button type="button" class="settings-row settings-link" data-action="close-account">注销账号</button>
    <button type="button" class="settings-row settings-logout" data-action="logout">退出登录</button>`;
}

function renderChats() {
  return identityHeader() + `
    <section class="page-content messages-page">${nameSearchBox('chat-search', '搜索聊天名称', state.search, 'conversation-list', 'messages-search')}
    <div id="conversation-list">${conversationRows()}</div></section>`;
}

function nameSearchBox(id, label, value, results, extraClass = '') {
  return `<div class="search-box name-search ${extraClass}"><label for="${id}" aria-hidden="true">${icon('search')}</label>
    <input id="${id}" aria-label="${label}" placeholder="${label}" value="${h(value)}" autocomplete="off">
    <button type="button" class="name-search-clear" data-action="clear-name-search" aria-label="清空搜索" aria-controls="${results}" ${value ? '' : 'hidden'}>${icon('close')}</button>
  </div>`;
}

function conversationName(conversation) {
  return conversation.type === 'room' ? '本次双人房间' : conversation.peer?.nickname || conversation.title || '双人房间';
}

function conversationRows() {
  const query = state.search.trim().toLowerCase();
  const conversations = state.conversations.filter(c => conversationName(c).toLowerCase().includes(query));
  if (!conversations.length) return query ? '<p class="search-empty" role="status">没有匹配的聊天</p>' : emptyListHint();
  return conversations.map(c => {
    const id = h(c.id);
    const name = h(conversationName(c));
    if (c.type === 'room') return `<button class="conversation private-room-row" data-action="open-conversation" data-id="${id}"><span class="avatar room-avatar" aria-hidden="true">${icon('shield')}</span><span class="row-body"><span class="row-title"><span class="name">${name}</span><span class="tag">临时</span></span><span class="row-desc">${c.admission === 'pending' ? '等待房主确认' : '进行中 · 退出后清除'}</span></span></button>`;

    const unread = c.unreadCount;
    const showBadge = unread && !listBusy.has(c.id + ':read');
    return `
      <div class="conversation-shell" data-id="${id}">
        <div class="conversation-actions" role="group" aria-label="聊天操作" aria-hidden="true">
          <button tabindex="-1" data-action="conversation-read" data-id="${id}" data-mode="${unread ? 'read' : 'unread'}">${unread ? '标为已读' : '标为未读'}</button>
          <button tabindex="-1" data-action="conversation-hide" data-id="${id}">不显示</button>
          <button tabindex="-1" data-action="conversation-delete" data-id="${id}">删除</button>
        </div>
        <button class="conversation${unread ? ' has-unread' : ''}" aria-expanded="false" data-action="open-conversation" data-id="${id}">
          ${friendAvatar(c.peer)}
          <span class="row-body">
            <span class="row-title"><span class="name">${name}</span><span class="row-time">${listTime(c.lastMessage?.createdAt || c.createdAt)}</span></span>
            <span class="row-desc">${h(messageLabel(c.lastMessage) || '从一句你好开始吧')}</span>
          </span>
        </button>
        ${showBadge ? `<button type="button" class="unread-badge" data-id="${id}" aria-label="${name}，${unread} 条未读，拖动后松手或按回车标为已读"><span class="unread-count" aria-hidden="true">${unread > 99 ? '99+' : unread}</span></button>` : ''}
      </div>`;
  }).join('');
}

function emptyListHint(contacts = false) {
  return '<p class="empty-list-hint">' + (contacts ? '去找找你的朋友吧。' : '点击右上角 ＋，开始聊天') + '</p>';
}

function letterFor(name) {
  if (/^[A-Za-z]/.test(name)) return name[0].toUpperCase();
  if (!/^[\u4e00-\u9fa5]/.test(name)) return '#';
  const boundaries = ['阿','八','嚓','搭','蛾','发','噶','哈','击','喀','垃','妈','拿','哦','啪','期','然','撒','塌','挖','昔','压','匝'];
  const letters = 'ABCDEFGHJKLMNOPQRSTWXYZ';
  let result = '#';
  boundaries.forEach((b, i) => { if (name.localeCompare(b, 'zh-CN-u-co-pinyin') >= 0) result = letters[i]; });
  return result;
}

function contactGroupsHtml() {
  const query = state.contactSearch.trim().toLowerCase();
  const groups = new Map();
  state.friends.filter(u => u.nickname.toLowerCase().includes(query)).sort((a, b) => a.nickname.localeCompare(b.nickname, 'zh-CN-u-co-pinyin')).forEach(user => {
    const letter = letterFor(user.nickname); if (!groups.has(letter)) groups.set(letter, []); groups.get(letter).push(user);
  });
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#';
  const entries = [...groups].sort(([a], [b]) => alphabet.indexOf(a) - alphabet.indexOf(b));
  const showIndex = state.friends.length > 12 && groups.size > 1 && !query;
  return `${showIndex ? `<div class="alphabet" aria-label="好友字母索引">${entries.map(([letter]) => `<button data-action="scroll-letter" data-letter="${letter}" aria-label="跳转到 ${letter}">${letter}</button>`).join('')}</div>` : ''}
    ${groups.size ? entries.map(([letter, users]) => `<section class="contact-group" id="group-${letter}"><h2 class="letter-label">${letter}</h2>${users.map(user => `<div class="contact-row"><button class="contact-profile" data-social-action="profile" data-id="${h(user.id)}">${friendAvatar(user)}<span>${h(user.nickname)}</span></button><button class="text-btn" data-action="chat-friend" data-id="${h(user.id)}" aria-label="和${h(user.nickname)}聊天">${icon('chat')}</button></div>`).join('')}</section>`).join('') : (query ? '<p class="search-empty" role="status">没有匹配的联系人</p>' : emptyListHint(true))}`;
}

function updateContactGroups() {
  const groups = $('#contact-groups');
  if (groups) groups.innerHTML = contactGroupsHtml();
}

function updateNameSearch(input) {
  const chats = input.id === 'chat-search';
  const key = chats ? 'search' : 'contactSearch';
  if (state[key] === input.value) return;
  state[key] = input.value;
  const clear = input.parentElement.querySelector('.name-search-clear');
  clear.hidden = !input.value;
  const list = chats ? $('#conversation-list') : $('#contact-groups');
  if (chats) swipes.close();
  list.innerHTML = chats ? conversationRows() : contactGroupsHtml();
  social.hydrate(list);
}

function friendRequestSummary() {
  const count = state.requests.incoming.length;
  return count ? `${count} 条待处理` : '';
}

function renderFriends() {
  return identityHeader() + `
    <section class="page-content contacts-page">${nameSearchBox('contact-search', '搜索联系人姓名', state.contactSearch, 'contact-groups')}
    <button type="button" class="friend-request-entry" data-action="friend-requests">${icon('people')}<span>好友申请</span><span id="friend-request-count">${friendRequestSummary()}</span>${icon('chevron')}</button>
    <div class="contacts-wrap" id="contact-groups">${contactGroupsHtml()}</div></section>`;
}

function conversationTitle(c = state.active) { return c?.peer?.nickname || c?.title || '等待对方加入'; }
function getDraft(id = state.active?.id) {
  if (!state.drafts.has(id)) state.drafts.set(id, { text: '', textMarks:[], selection:{start:0,end:0,direction:'forward',focused:false}, revision: 0, sent: false, sending: false, error: '', pendingId: null });
  return state.drafts.get(id);
}
function latestFor(userId, id = state.active?.id) { return state.latest.get(id)?.get(userId); }

function liveHeader(history = false) { return chat.headerHTML(history); }

function renderLive() {
  if (!state.active) { state.view = 'home'; return renderHome(); }
  app.innerHTML = chat.liveHTML(); chat.mount();
}

function updateConnection() {
  samePageUI.sync();
  document.querySelectorAll('.identity-topbar .connection-dot,.connection-bar .connection-dot').forEach(dot => dot.classList.toggle('online', state.connected));
  document.querySelectorAll('.identity-topbar .connection-dot').forEach(dot => {
    dot.classList.toggle('invisible', presenceMode(state.me) === 'invisible');
    dot.classList.toggle('dnd', state.connected && presenceMode(state.me) === 'dnd');
  });
  document.querySelectorAll('[data-connection-label]').forEach(label => {
    label.dataset.connected = String(state.connected);
    label.textContent = label.closest('.identity-topbar') ? presenceLabel(state.me,state.connected) : (state.connected ? '实时连接已就绪' : '正在重新连接实时服务…');
  });
  updateLive();
}

function updateLive() {
  samePageUI.sync(); chat.update(); }

function renderHistory() {
  if (!state.active) { state.view = 'home'; return renderHome(); }
  const meta=historyState(),messages=state.messages.get(state.active.id)||[];
  const rows=historyRows(messages).map(({message,day,showAuthor})=>{
    const mine=message.senderId===state.me.id,user=mine?state.me:state.active.peer;
    const divider=day?`<div class="day-divider"><button type="button" data-chat="history-date" data-day="${day}" aria-label="查看${historyDayLabel(day)}的聊天">${historyDayLabel(day)}</button></div>`:'';
    const font=writingFamily(chat.prefs.readerFont&&chat.prefs.readerFont!=='original'?chat.prefs.readerFont:writingStyle(message.writingStyle).font);
    return divider+`<article class="message ${mine?'mine':''} ${message.id===meta.targetId?'search-target':''}" data-message-id="${h(message.id)}" tabindex="0" aria-label="${mine?'我':h(user?.nickname||'对方')}的聊天记录，长按或按菜单键显示操作"><div class="message-content">${showAuthor?`<div class="message-name">${mine?'我':h(user?.nickname||'对方')}</div>`:''}<div class="bubble" style="--history-font:${font}">${referenceHTML(message.reference)}${chat.contentHTML(message,markedHTML(message.text,message.textMarks,h,message.id===meta.targetId?meta.query:''),false,true)}</div><div class="message-time">${historyClock(message.createdAt)}</div></div></article>`;
  }).join('');
  app.innerHTML=liveHeader(true)+`<section class="history-page history-paper">${state.active.status==='ended'?'<p class="history-ended">已结束的房间保留只读记录</p>':''}<div class="history-toolbar"><button type="button" data-chat="history-date">按日期查找</button>${state.hasMore.get(state.active.id)?`<button type="button" data-action="load-more" ${meta.loading?'disabled':''}>↑ 查看更早记录</button>`:''}${meta.context?`<button type="button" data-action="history-latest">${meta.pendingNew?'有新消息，查看最新':'回到最新记录'}</button>`:''}</div>${meta.error?`<p class="history-error inline-error" role="alert">${h(meta.error)} <button data-action="retry-history" class="text-btn">重新加载</button></p>`:''}<div class="history-scroll" id="history-surface" aria-label="聊天记录"><div id="history-messages">${rows||(meta.loading?'<p class="history-loading" role="status">正在加载记录…</p>':emptyState('history','还没有正式发送的消息',''))}</div>${meta.hasNewer?`<button class="load-more" data-action="load-newer" ${meta.loading?'disabled':''}>查看之后的记录 ↓</button>`:rows?'<p class="history-footer">已到最新记录</p>':''}</div></section>`;
  chat.hydrate();
}

function historyState(id = state.active?.id) {
  if (!state.historyMeta.has(id)) state.historyMeta.set(id, { hasNewer: false, context: false, targetId: '', query: '', loading: false, error: '', pendingNew: false });
  return state.historyMeta.get(id);
}

function historyAnchor() {
  const scroller = $('#history-surface');
  if (!scroller) return null;
  const rect = scroller.getBoundingClientRect();
  const node = [...scroller.querySelectorAll('.message')].find(item => item.getBoundingClientRect().bottom >= rect.top + 8);
  return { id: node?.dataset.messageId, offset: node ? node.getBoundingClientRect().top - rect.top : 0, top: scroller.scrollTop, nearBottom: scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80 };
}

function restoreHistory(anchor, { targetId = '', bottom = false } = {}) {
  const epoch = authEpoch, navigation = navigationRevision, id = state.active?.id;
  requestAnimationFrame(() => {
    if (epoch !== authEpoch || navigation !== navigationRevision || state.view !== 'history' || state.active?.id !== id) return;
    const scroller = $('#history-surface'); if (!scroller) return;
    if (bottom && !targetId) { scroller.scrollTop = scroller.scrollHeight; return; }
    const key = targetId || anchor?.id;
    const node = key && [...scroller.querySelectorAll('.message')].find(item => item.dataset.messageId === key);
    if (node) {
      const offset = targetId ? (scroller.clientHeight - node.offsetHeight) / 2 : anchor.offset;
      scroller.scrollTop += node.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset;
      if (targetId) node.focus({ preventScroll: true });
    } else scroller.scrollTop = bottom ? scroller.scrollHeight : anchor?.top || 0;
  });
}

const messageOrder = (a, b) => Number.isSafeInteger(a.sequence) && Number.isSafeInteger(b.sequence) ? a.sequence - b.sequence : new Date(a.createdAt) - new Date(b.createdAt);

function referenceHTML(reference) {
  if (!reference) return '';
  return `<div class="message-reference"><strong>↪ ${h(reference.available ? reference.label || '朋友分享' : '原内容已不可访问')}</strong>${reference.available ? `<span>${h(reference.text || '')}</span>` : ''}</div>`;
}

function sparkle(target) {
  motion.confirm($(target));
}

async function refreshBootstrap({ quiet = false } = {}) {
  if (!state.token || !state.me) return;
  if (bootstrapRunning) { bootstrapAgain = true; return; }
  bootstrapRunning = true;
  const epoch = authEpoch, content = contentGeneration, listRevision = listMutationRevision, presenceEpoch = accountPresenceEpoch;
  const owner = ++bootstrapOwner;
  try {
    const result = await api('/bootstrap');
    if (epoch !== authEpoch) return;
    if (presenceEpoch !== accountPresenceEpoch) { bootstrapAgain = true; return; }
    if (listRevision !== listMutationRevision) { bootstrapAgain = true; return; }
    for (const change of result.conversationStates || []) {
      const changed = (change.clearVersion || 0) > (clearVersions.get(change.conversationId) || 0) || change.clearBeforeSequence > (clearedSequences.get(change.conversationId) || 0);
      applyHistoryCutoff(change.conversationId, change.clearBeforeSequence, change.clearVersion || 0);
      if (changed && change.hidden && state.active?.id === change.conversationId) { detailController?.abort(); ++navigationRevision; state.active = null; state.view = 'home'; state.tab = 'chats'; schedulePresence(); }
    }
    result.conversations.forEach(c => applyHistoryCutoff(c.id, c.clearBeforeSequence || 0, c.clearVersion || 0));
    if (content !== contentGeneration) result.conversations.forEach(conversation => redactReference(conversation.lastMessage));
    state.me = result.user; samePageUI.session(state.token, result.samePage); motion.sync(); state.friends = result.friends; state.requests = result.requests;
    state.conversations = result.conversations.filter(c => !state.endedConversations.has(c.id)).map(reconcileConversation);
    watchRoomExpiry();
    state.loading = false; state.pageError = '';
    if (state.active) {
      const updated = state.conversations.find(c => c.id === state.active.id);
      if (!updated && state.active.type === 'room') { purgeRoom(state.active.id, '本次房间已结束，本机内容已清除。'); return; }
      if (updated) {
        const peerChanged = state.active.peer?.id !== updated.peer?.id || state.active.admission !== updated.admission;
        if (state.active.admission === 'pending' && updated.admission === 'member') { absorbLatest(updated.id, updated.lastMessage ? [updated.lastMessage] : []); chat.activate(); schedulePresence(); }
        const ended = state.active.status !== 'ended' && updated.status === 'ended';
        state.active = updated;
        if (peerChanged || ended) render(); else if (state.view === 'live') chat.update();
      }
    }
    if (state.view === 'home' || !quiet) render();
    if (state.modal?.type === 'requests') renderModal();
  } catch (error) {
    if (epoch !== authEpoch) return;
    if (error.status === 401) { await clearSession(); toast('登录已过期，请重新登录。'); }
    else if (!quiet) { state.loading = false; state.pageError = apiError(error); render(); }
  } finally {
    if (owner === bootstrapOwner) {
      bootstrapRunning = false;
      if (bootstrapAgain && state.token) { bootstrapAgain = false; refreshBootstrap({ quiet: true }); }
    }
  }
}

function reconcileConversation(snapshot) {
  const previous = state.active?.id === snapshot.id ? state.active : state.conversations.find(c => c.id === snapshot.id);
  if (snapshot.status === 'ended' || previous?.status === 'ended') state.endedConversations.add(snapshot.id);
  if (snapshot.type === 'room') {
    if ((previous?.roomVersion || 0) > (snapshot.roomVersion || 0)) return previous;
    return {...snapshot, status:state.endedConversations.has(snapshot.id)?'ended':snapshot.status};
  }
  const candidates = [previous?.lastMessage, ...(state.latest.get(snapshot.id)?.values() || []), snapshot.lastMessage].filter(Boolean);
  candidates.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return { ...snapshot, peer: snapshot.peer || previous?.peer || null,
    status: state.endedConversations.has(snapshot.id) ? 'ended' : snapshot.status,
    lastMessage: candidates[0] || null };
}

function absorbLatest(conversationId, messages) {
  const latest = state.latest.get(conversationId) || new Map();
  messages.forEach(message => {
    state.seenMessages.add(message.id);
    const old = latest.get(message.senderId);
    // A delayed snapshot cannot distinguish ordering within the same millisecond.
    // Keep the event-derived current value on ties.
    if (!old || new Date(message.createdAt) > new Date(old.createdAt)) latest.set(message.senderId, message);
  });
  state.latest.set(conversationId, latest);
  const mine = latest.get(state.me.id); const draft = getDraft(conversationId);
  draft.initialized = true; // The editor always contains the current unsent sentence.
}

async function openConversation(id, { history = false, messageId = '', query = '' } = {}) {
  if (!['live','history','loading'].includes(state.view)) { rememberHome(); conversationOrigin = {view:state.view,tab:state.tab}; }
  detailController?.abort(); const detail = new AbortController(); detailController = detail;
  const epoch = authEpoch, navigation = ++navigationRevision, content = contentGeneration, presenceEpoch = accountPresenceEpoch;
  const current = () => epoch === authEpoch && navigation === navigationRevision && !!state.me && !state.endedConversations.has(id);
  const previous = state.active?.id;
  if (previous && previous !== id) state.peerDrafts.delete(previous);
  state.bothPresent = false; state.peerPresent = false;
  const cached = state.conversations.find(conversation => conversation.id === id);
  state.view = 'loading';
  schedulePresence();
  if (cached) { state.active = cached; state.view = history || cached.status === 'ended' ? 'history' : 'live'; if(cached.admission!=='pending')chat.activate(); render(); }
  else app.innerHTML = `<div class="loading-screen"><img class="brand-icon" src="/icon.svg" alt="Typair"><p>正在打开你们的空间…</p><button class="secondary" data-action="back-home">返回聊天列表</button></div>`;
  try {
    const result = await api(`/conversations/${encodeURIComponent(id)}`, {signal:detail.signal});
    if (!current()) return false;
    if(presenceEpoch!==accountPresenceEpoch){result.conversation.peerOnline=null;if(result.conversation.peer)result.conversation.peer.presence=null;refreshBootstrap({quiet:true});}
    if (content !== contentGeneration) { result.lastMessages.forEach(redactReference); redactReference(result.conversation.lastMessage); }
    applyHistoryCutoff(id, result.conversation.clearBeforeSequence || 0, result.conversation.clearVersion || 0);
    state.active = reconcileConversation(result.conversation); absorbLatest(id, result.lastMessages);
    state.view = history || state.active.status === 'ended' ? 'history' : 'live';
    if (!cached && state.active.admission !== 'pending') chat.activate();
    watchRoomExpiry();
    let historyLoaded = true;
    if (state.view === 'history') {
      const meta = historyState(id);
      meta.targetId = messageId; meta.query = query; meta.context = !!messageId; meta.error = ''; meta.pendingNew = false;
      if (messageId) { state.messages.set(id, []); meta.hasNewer = false; }
      try { historyLoaded = await loadHistory(false, messageId ? { around: messageId, locate: true } : { latest: true }); }
      catch { historyLoaded = false; } // Keep the authorized history page and its retry action mounted.
    }
    else render();
    if (!current()) return false;
    // Reading already-authorized content is independent of a queued live-presence request.
    if (historyLoaded && state.active.type !== 'room') {
      const meta = historyState(id), lastVisible = state.messages.get(id)?.at(-1);
      const readBody = state.view === 'history' && meta.hasNewer && lastVisible ? { messageId: lastVisible.id } : {};
      api(`/social/conversations/${encodeURIComponent(id)}/read`, {method:'POST',body:{...readBody,unreadVersion:state.active?.unreadVersion||0}}).then(() => { if (epoch !== authEpoch) return; const c = state.conversations.find(c => c.id === id); if(c && !meta.hasNewer) c.unreadCount=0; }).catch(() => {});
    }
    await schedulePresence();
    if (!current()) return false;
    if (state.bothPresent) syncDraft();
    if (!historyLoaded) return true;
    return true;
  } catch (error) {
    if (!current()) return false;
    if (isPrivateRoom(id) && [404,410].includes(error.status)) { purgeRoom(id, '本次房间已失效，本机内容已清除。'); return false; }
    if (cached) { toast(apiError(error)); return false; }
    state.view = conversationOrigin?.view === 'social' ? 'social' : 'home'; state.active = null; render(); toast(apiError(error)); schedulePresence();
    return false;
  }
}

async function loadHistory(older = false, { around = '', day = '', newer = false, latest = false, locate = false, preserve = false } = {}) {
  if (!state.active) return false;
  const epoch = authEpoch, navigation = navigationRevision, content = contentGeneration;
  const id = state.active.id; const old = state.messages.get(id) || [];
  const oldIds = new Set(old.map(message => message.id)), meta = historyState(id);
  const request = (historyRequests.get(id) || 0) + 1; historyRequests.set(id, request);
  const cursor = around ? `&around=${encodeURIComponent(around)}` : older && old.length ? `&before=${encodeURIComponent(old[0].id)}` : newer && old.length ? `&after=${encodeURIComponent(old.at(-1).id)}` : '';
  const current = () => epoch === authEpoch && content === contentGeneration && historyRequests.get(id) === request && !!state.me && !state.endedConversations.has(id);
  meta.loading = true; meta.error = '';
  if (state.view === 'history' && state.active?.id === id && !old.length) render();
  for (const button of app.querySelectorAll('[data-action="load-more"],[data-action="load-newer"]')) button.disabled = true;
  try {
    const result = await api(`/conversations/${encodeURIComponent(id)}/messages?limit=40${day?'&day='+encodeURIComponent(day):cursor}`);
    if (!current()) return false;
    if (around && (result.targetMessageId !== around || !result.messages.some(message => message.id === around))) throw new Error('当前服务尚不支持消息定位，请重启本地服务后重试。');
    const anchor = historyAnchor(), cached = state.messages.get(id) || [];
    const freshIds = new Set(result.messages.map(message => message.id));
    // Around searches create one contiguous window; SSE messages outside that
    // window update the latest-message cache, without bridging missing pages.
    const extra = around || day || latest ? cached.filter(message => !oldIds.has(message.id) && !result.hasNewer) : cached;
    const combined = [...result.messages, ...extra.filter(message => !freshIds.has(message.id))];
    state.messages.set(id, [...new Map(combined.map(message => [message.id, message])).values()].sort(messageOrder));
    if (!newer) state.hasMore.set(id, result.hasMore);
    if (!older) meta.hasNewer = Boolean(result.hasNewer);
    if (around || day) meta.context = true;
    if(day){meta.targetId=result.targetMessageId||'';meta.query='';}
    if (latest) { meta.context = false; meta.targetId = ''; meta.query = ''; meta.pendingNew = false; }
    meta.loading = false;
    result.messages.forEach(message => state.seenMessages.add(message.id));
    if (navigation === navigationRevision && state.view === 'history' && state.active?.id === id) {
      render();
      restoreHistory(anchor, { targetId: locate ? result.targetMessageId||around : '', bottom: !older && !newer && !locate && !preserve });
    }
    return true;
  } catch (error) {
    if (!current() || navigation !== navigationRevision) return false;
    if(day){meta.loading=false;throw error;}
    meta.loading = false; meta.error = `历史加载失败：${apiError(error)}`;
    if (state.view === 'history' && state.active?.id === id) { const anchor = historyAnchor(); render(); restoreHistory(anchor); }
    throw error;
  } finally {
    if (current()) {meta.loading = false;for(const button of app.querySelectorAll('[data-action="load-more"],[data-action="load-newer"]'))button.disabled=false;}
  }
}

async function refreshHistory() {
  if (!state.active || state.view !== 'history') return;
  const anchor = historyAnchor(), meta = historyState();
  if (anchor?.id && (meta.hasNewer || meta.context || !anchor.nearBottom)) await loadHistory(false, { around: anchor.id, preserve: true });
  else await loadHistory(false, { preserve: true });
}

function desiredPresence() {
  chat.route();
  const active = state.active;
  const visible = document.visibilityState === 'visible';
  return {
    clientId, conversationId: active && active.admission !== 'pending' && state.view !== 'home' ? active.id : null,
    view: active?.admission === 'pending' ? 'away' : state.connected && visible && state.view === 'live' && active?.status === 'active' ? 'live' : visible && state.view === 'history' ? 'history' : 'away',
    revision: ++presenceRevision, shareDraft: active ? !getDraft(active.id).private && !challenge.open : true,
    inChallenge: challenge.open && !!challenge.game
  };
}

function schedulePresence() {
  const payload = desiredPresence();
  if(payload.view!=='live'||!payload.shareDraft)cancelDraftPublishing();
  if (payload.view !== 'live') { state.bothPresent = false; state.peerPresent = false; if (state.active) state.peerDrafts.delete(state.active.id); updateLive(); }
  if (!state.token || !state.connected) return Promise.resolve();
  const token = state.token, epoch = authEpoch;
  presenceQueue = presenceQueue.catch(() => {}).then(async () => {
    if (epoch !== authEpoch || state.token !== token || !state.connected) return;
    try {
      const result = await api('/presence', { method: 'POST', body: payload });
      if (result.roomExpiresAt && payload.conversationId && !state.endedConversations.has(payload.conversationId)) {
        for (const c of [state.active,...state.conversations]) if(c?.id === payload.conversationId && (c.roomVersion||0)<=(result.roomVersion||0)){c.expiresAt=result.roomExpiresAt;c.roomVersion=result.roomVersion;} watchRoomExpiry();
      }
      if (epoch !== authEpoch || state.token !== token || payload.revision !== presenceRevision || payload.conversationId !== state.active?.id || state.view !== 'live' || state.active?.status === 'ended') return;
      const wasTogether = state.bothPresent;
      state.peerPresent = result.peerPresent; state.bothPresent = result.bothPresent; state.peerSharing = result.peerSharing !== false;
      if (!state.bothPresent) state.peerDrafts.delete(state.active.id);
      updateLive();
      if (!wasTogether && state.bothPresent) syncDraft();
    } catch (error) {
      if (epoch !== authEpoch || state.token !== token) return;
      if (isPrivateRoom(payload.conversationId) && [404,410].includes(error.status)) { purgeRoom(payload.conversationId, '本次房间已结束，本机内容已清除。'); return; }
      state.bothPresent = false; updateLive();
      if (error.status === 401) clearSession();
    }
  });
  return presenceQueue;
}

let draftController;
const draftPublisher=new DraftPump(publishDraft,80);
function cancelDraftPublishing(){draftPublisher.reset();draftController?.abort();draftController=null;}
function deferDraft() {draftPublisher.request();}
function syncDraft() {draftPublisher.request(true);}


async function publishDraft() {
  const c = state.active;
  if (!c || state.view !== 'live' || challenge.open || !state.connected || !state.bothPresent || document.visibilityState !== 'visible' || state.composing || c.status === 'ended') return;
  const epoch = authEpoch;
  const draft = getDraft();
  if (draft.sent || draft.sending || draft.private || draft.awaitingInput) return;
  draft.revision += 1;const controller=new AbortController();draftController=controller;
  try {await api(`/conversations/${encodeURIComponent(c.id)}/draft`,{method:'POST',body:{clientId,text:draft.text,textMarks:draft.textMarks||[],selection:draft.selection,revision:draft.revision},signal:controller.signal,timeoutMs:2000});}
  catch(error){if(epoch===authEpoch&&error.status===401)clearSession();}
  finally{if(draftController===controller)draftController=null;}
}

function applyMessage(message, animate = true) {
  if (!message || isPrivateRoom(message.conversationId) && (state.endedConversations.has(message.conversationId) || !state.conversations.some(c => c.id === message.conversationId) && state.active?.id !== message.conversationId)) return;
  if ((message.sequence || 0) <= (clearedSequences.get(message.conversationId) || 0)) return;
  if (!isPrivateRoom(message.conversationId)) social.calendarChanged();
  if (!message || !state.me) return;
  chat.acknowledgePlaced(message);
  const unseen = !state.seenMessages.has(message.id); state.seenMessages.add(message.id);
  const id = message.conversationId;
  const viewingHistory = state.active?.id === id && state.view === 'history';
  const anchor = viewingHistory ? historyAnchor() : null;
  const meta = historyState(id);
  const latest = state.latest.get(id) || new Map();
  const previous = latest.get(message.senderId);
  if (!previous || unseen && new Date(message.createdAt) >= new Date(previous.createdAt)) latest.set(message.senderId, message);
  state.latest.set(id, latest);
  const rows = state.messages.get(id) || [];
  if (!rows.some(m => m.id === message.id) && !meta.hasNewer) { rows.push(message); rows.sort(messageOrder); }
  else if (meta.hasNewer && unseen) meta.pendingNew = true;
  state.messages.set(id, rows);
  const conversation = state.conversations.find(c => c.id === id);
  if (conversation && (!conversation.lastMessage || unseen && new Date(message.createdAt) >= new Date(conversation.lastMessage.createdAt))) { conversation.lastMessage = message; state.conversations.sort((a, b) => new Date(b.lastMessage?.createdAt || b.createdAt) - new Date(a.lastMessage?.createdAt || a.createdAt)); }
  if (message.senderId === state.me.id) {
    confirmSentence(message);
  } else if (!preservesSharedDraft(message,state.peerDrafts.get(id))) state.peerDrafts.delete(id);
  if (state.active?.id === id && unseen) chat.remember(message);
  if (state.active?.id === id) {
    if (document.visibilityState === 'visible' && (state.view === 'live' || viewingHistory && !meta.hasNewer && anchor?.nearBottom)) api(`/social/conversations/${encodeURIComponent(id)}/read`,{method:'POST',body:{messageId:message.id,unreadVersion:state.active?.unreadVersion||0}}).catch(()=>{});
    if (state.view === 'live') { updateLive(); if (unseen && animate && !message.stickerId && !message.effect) sparkle(message.senderId === state.me.id ? '#self-panel' : '#peer-panel'); }
    if (viewingHistory) { render(); restoreHistory(anchor, { bottom: !meta.hasNewer && (!anchor || anchor.nearBottom) }); }
  } else if (state.view === 'home') render();
}

function clearSentences(id) {
  sentenceQueues.delete(id); parkedDrafts.delete(id);
  for (const [key,value] of sentenceControllers) if (value.conversationId === id) { value.controller.abort(); sentenceControllers.delete(key); }
}
function sentencePreview(id = state.active?.id) {
  const queue = sentenceQueues.get(id) || [];
  return {item:queue[0] || null,waiting:Math.max(0,queue.length-1),editing:!!getDraft(id).editingId};
}
function confirmSentence(message) {
  const queue=sentenceQueues.get(message.conversationId);
  const index=queue?.findIndex(item=>item.id===message.clientMessageId) ?? -1;
  if(index<0)return;
  const [item]=queue.splice(index,1);item.snapshot.sent=true;chat.discardPreview(item.snapshot);
  if(!queue.length)sentenceQueues.delete(message.conversationId);
  pumpSentences(message.conversationId);
}
async function pumpSentences(id) {
  const item=sentenceQueues.get(id)?.[0];
  if(!item||item.state!=='queued'||!state.me||state.endedConversations.has(id))return;
  const epoch=authEpoch,content=contentGeneration,token=state.token;
  const valid=()=>epoch===authEpoch&&token===state.token&&!!state.me&&!state.endedConversations.has(id)&&sentenceQueues.get(id)?.includes(item);
  item.state='sending';if(state.active?.id===id)updateLive();
  try {
    await chat.prepareSend(item.snapshot,id,valid);
    if(!valid())return;
    // Attachment upload belongs to this immutable sentence, not the new editor.
    item.body={...item.body,...chat.payload(item.snapshot)};
    const controller=new AbortController();sentenceControllers.set(item.id,{controller,conversationId:id});
    const message=await api(`/conversations/${encodeURIComponent(id)}/messages`,{method:'POST',body:item.body,signal:controller.signal});
    if(epoch!==authEpoch||state.endedConversations.has(id))return;
    if(content!==contentGeneration)redactReference(message);
    applyMessage(message);
  } catch(error) {
    if(!valid())return;
    item.state=error.status>=400&&error.status<500&&![408,429].includes(error.status)?'failed':'unconfirmed';
    item.error=apiError(error);if(state.active?.id===id)updateLive();
  } finally {sentenceControllers.delete(item.id);}
}
async function submitMessage() {
  if(!state.active||state.active.status!=='active'||state.composing)return;
  const id=state.active.id,draft=getDraft(id),queue=sentenceQueues.get(id)||[];
  if(!chat.canSend(draft)||draft.preparingAttachments)return;
  if(queue.length>=8&&!draft.editingId){toast('待发送内容较多，请先处理上一句');return;}
  clearTimeout(draftTimer);cancelDraftPublishing();
  const snapshot={...draft,attachments:[...(draft.attachments||[])],textMarks:[...(draft.textMarks||[])]};
  const key=uuid(),revision=++draft.revision;snapshot.revision=revision;
  const item={id:key,conversationId:id,snapshot,text:snapshot.text,label:messageLabel({text:snapshot.text,stickerId:snapshot.stickerId,kind:snapshot.voiceBlob?'voice':snapshot.attachments?.[0]?.kind||'text'}),state:'queued',error:'',
    body:{text:snapshot.text,clientMessageId:key,clientId,draftRevision:revision,...(snapshot.reference?{reference:snapshot.reference}:{}),...chat.payload(snapshot)}};
  const replacement=queue.findIndex(entry=>entry.id===draft.editingId);
  if(replacement>=0)queue.splice(replacement,1,item);else queue.push(item);
  sentenceQueues.set(id,queue);
  const next=nextDraft(draft,parkedDrafts.get(id));parkedDrafts.delete(id);state.drafts.set(id,next);
  chat.selection=[next.text.length,next.text.length];chat.penOpen=false;chat.penDismissed='';
  const input=$('#draft-input');if(input){input.value=next.text;input.setSelectionRange(...chat.selection);input.focus({preventScroll:true});}
  updateLive();syncDraft();
  motion.animate($('#chat-outgoing'),[{opacity:.55,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:170});
  await pumpSentences(id);
}
async function retrySentence() {
  const id=state.active?.id,item=sentenceQueues.get(id)?.[0];if(!item||!['failed','unconfirmed'].includes(item.state))return;
  item.state='queued';item.error='';await pumpSentences(id);
}
function editFailedSentence() {
  const id=state.active?.id,item=sentenceQueues.get(id)?.[0],draft=getDraft(id);
  if(!item||item.state!=='failed'||parkedDrafts.has(id))return;
  if(state.composing||draft.preparingAttachments||chat.uploading||chat.recording||chat.recordingPending){toast('请先完成当前输入或附件预览');return;}
  cancelDraftPublishing();parkedDrafts.set(id,draft);
  const copy={...item.snapshot,revision:draft.revision,private:draft.private,initialized:true,awaitingInput:false,sent:false,sending:false,error:'',pendingId:null,editingId:item.id,markUndo:[]};
  state.drafts.set(id,copy);item.state='editing';updateLive();const input=$('#draft-input');if(input){input.focus({preventScroll:true});input.setSelectionRange(copy.text.length,copy.text.length);}syncDraft();
}
function cancelSentenceEdit() {
  const id=state.active?.id,draft=getDraft(id),parked=parkedDrafts.get(id);if(!parked)return;
  cancelDraftPublishing();const item=sentenceQueues.get(id)?.find(entry=>entry.id===draft.editingId);if(item)item.state='failed';
  state.drafts.set(id,nextDraft(draft,parked));parkedDrafts.delete(id);updateLive();syncDraft();
}

function editDraft(text) {
  const draft = getDraft();draft.awaitingInput=false;draft.typingAt=Date.now();if(draft.text!==text)draft.markUndo=[];draft.textMarks=rebaseMarks(draft.text,text,draft.textMarks);draft.text = text;draft.sent = false;
  const input=$('#draft-input');draft.selection=textSelection(text,input?{start:input.selectionStart,end:input.selectionEnd,direction:input.selectionDirection,focused:document.activeElement===input}:draft.selection);
  // A failed request owns its immutable ID. Editing starts a new message attempt.
  draft.pendingId = null; draft.error = '';
  if (!state.composing) deferDraft();
  updateLive();
}

function resetSentText(input) {
  const draft = getDraft();
  if (draft.sent) { input.value = ''; draft.text = ''; draft.textMarks=[];draft.selection=textSelection('',{start:0,end:0,focused:true}); draft.sent = false; draft.error = ''; draft.pendingId = null; draft.reference = null; draft.reply = null; draft.attachments = []; draft.stickerId = ''; chat.discardPreview(draft); $('.draft-reference')?.remove(); }
}

async function connectStream() {
  if (!state.token || !state.me) return;
  streamController?.abort(); clearTimeout(reconnectTimer);
  const controller = new AbortController(); streamController = controller;
  const epoch = authEpoch; const token = state.token; const generation = ++streamGeneration;
  try {
    const response = await fetch(`/api/events?clientId=${encodeURIComponent(clientId)}`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
    if (!response.ok) { const error = new Error('实时连接暂时不可用'); error.status = response.status; throw error; }
    const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
    while (true) {
      const { done, value } = await reader.read(); if (done) throw new Error('实时连接已断开');
      if (epoch !== authEpoch || generation !== streamGeneration || controller.signal.aborted) return;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let separator;
      while ((separator = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, separator); buffer = buffer.slice(separator + 2);
        const data = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (data) { try { const event = JSON.parse(data); handleEvent(event, generation); } catch (error) { console.warn('Unable to process realtime event', error.message); } }
      }
    }
  } catch (error) {
    if (epoch !== authEpoch || generation !== streamGeneration || controller.signal.aborted) return;
    state.connected = false; state.bothPresent = false; state.peerPresent = false; state.peerDrafts.clear(); updateConnection();
    if (error.status === 401) { await clearSession(); toast('登录已过期，请重新登录。'); return; }
    reconnectTimer = setTimeout(() => { if (state.token && epoch === authEpoch) connectStream(); }, 1800);
  }
}

async function handleConnected(generation) {
  const epoch = authEpoch;
  const connected = () => epoch === authEpoch && generation === streamGeneration && !!state.me;
  if (!connected()) return;
  state.connected = true; state.reconnecting = false; updateConnection();
  // SSE is an invalidation stream, not an event replay log. Permissions may have
  // changed while offline, so reconnect must actively reauthorize old pixels.
  invalidateReferences(); social.invalidate();
  clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => { if (connected() && state.connected && document.visibilityState === 'visible' && ['live','history'].includes(state.view) && state.active?.status === 'active') schedulePresence(); }, 10000);
  await flushRoomEnds();
  await refreshBootstrap({ quiet: true });
  if (!connected()) return;
  if (state.active?.type === 'room') { await verifyPrivateRoom(); return; }
  const navigation = navigationRevision;
  const current = () => connected() && navigation === navigationRevision;
  if (state.active && state.view !== 'home') {
    try {
      const id = state.active.id;
      const content = contentGeneration;
      const presenceEpoch = accountPresenceEpoch;
      const detail = await api(`/conversations/${encodeURIComponent(id)}`);
      if (!current() || state.active?.id !== id || state.view === 'home') return;
      if(presenceEpoch!==accountPresenceEpoch){detail.conversation.peerOnline=null;if(detail.conversation.peer)detail.conversation.peer.presence=null;refreshBootstrap({quiet:true});}
      if (content !== contentGeneration) { detail.lastMessages.forEach(redactReference); redactReference(detail.conversation.lastMessage); }
      state.active = reconcileConversation(detail.conversation); absorbLatest(id, detail.lastMessages);
      if (state.view === 'history') await refreshHistory();
      else updateLive();
    } catch (error) { if (current()) toast(apiError(error)); }
  }
  if (!current()) return;
  await schedulePresence();
  if (!current()) return;
  if (state.bothPresent) syncDraft();
}

function handleEvent(event, generation) {
  if (generation !== streamGeneration || !state.me) return;
  if (event.type === 'blocks.changed') { handleBlocksChanged(data.peerId, data.blocked); return; }
  const data = event.data || {};
  if (event.type === 'challenge.changed') { if (data.conversationId === challenge.id) challenge.refresh(); return; }
  if (samePageUI.event(event)) return;
  if (event.type === 'connected') { samePageUI.refresh(); handleConnected(generation); return; }
  if (event.type === 'profile.changed') {
    ++accountPresenceEpoch;
    // Hide the old badge while revalidating an invalidated status or its audience.
    const clear = user => user?.id === data.userId ? {...user,presence:null} : user;
    state.friends = state.friends.map(clear);
    state.conversations = state.conversations.map(c => ({...c,peer:clear(c.peer),peerOnline:c.peer?.id===data.userId?null:c.peerOnline}));
    if(state.active?.peer?.id===data.userId){state.active={...state.active,peer:clear(state.active.peer),peerOnline:null};}
    if(state.view==='home') render();
    invalidateReferences();
    social.invalidate(event.data);
    if(state.view==='history')document.querySelectorAll('.message-reference').forEach(node=>{node.textContent='原内容正在重新验证访问权限…';});
    if(state.view==='history') refreshHistory().catch(()=>{});
    refreshBootstrap({quiet:true});
    return;
  }
  if (event.type === 'conversation.list-changed') {
    social.calendarChanged();
    ++listMutationRevision; applyHistoryCutoff(data.conversationId, data.clearBeforeSequence || 0, data.clearVersion || 0);
    if (data.hidden) state.conversations = state.conversations.filter(c => c.id !== data.conversationId);
    if (data.action === 'delete' && state.active?.id === data.conversationId) { detailController?.abort(); ++navigationRevision; chat.leave(); state.active = null; state.view = 'home'; state.tab = 'chats'; schedulePresence(); }
    if (state.view === 'home') render(); refreshBootstrap({quiet:true}); return;
  }
  if (event.type === 'state.changed') { refreshBootstrap({ quiet: true }); return; }
  if (event.type === 'chat.changed') { if (data.conversationId === state.active?.id) chat.refresh().catch(error => toast(apiError(error))); return; }
  if(event.type==='chat.writing-style'){if(data.conversationId===state.active?.id&&data.userId===state.active.peer?.id){chat.peerStyle=data.writingStyle;chat.update();}return;}
  if(event.type==='chat.sticker-interaction'){chat.interactionEvent(data);return;}
  if (event.type === 'chat.live-reaction') { if (data.conversationId === state.active?.id && state.bothPresent && state.connected) chat.effect('', data.emoji, data.userId, data.eventId); return; }
  if (event.type === 'message.created') { applyMessage(data.message); return; }
  if (event.type === 'room.updated') { refreshBootstrap({quiet:true}); return; }
  if (event.type === 'room.ended') { purgeRoom(data.conversationId, '本次房间已结束，本机内容已清除。'); watchRoomExpiry(); return; }
  if (data.conversationId !== state.active?.id || state.view !== 'live' || state.active.status === 'ended') return;
  if (event.type === 'presence.changed') {
    const wasTogether = state.bothPresent;
    state.peerPresent = data.peerPresent; state.peerSharing = data.peerSharing !== false; state.bothPresent = data.bothPresent && state.connected && document.visibilityState === 'visible';
    challenge.setPeerVisit(data.peerChallengeVisit || '');
    if (!state.bothPresent) state.peerDrafts.delete(data.conversationId);
    updateLive(); if (!wasTogether && state.bothPresent) syncDraft();
  } else if (event.type === 'draft.changed' && state.bothPresent && state.connected) {
    const old = state.peerDrafts.get(data.conversationId);
    if (old && old.clientId === data.clientId && old.revision >= data.revision) return;
    data.receivedAt=old?.text===data.text&&JSON.stringify(old?.selection)===JSON.stringify(data.selection)?old.receivedAt:Date.now();state.peerDrafts.set(data.conversationId, data); updateLive();
  } else if (event.type === 'draft.cleared') { state.peerDrafts.delete(data.conversationId); updateLive(); }
}

function invalidateReferences() {
  contentGeneration++;
  for (const messages of state.messages.values()) messages.forEach(redactReference);
  for (const messages of state.latest.values()) for (const message of messages.values()) redactReference(message);
  for (const conversation of state.conversations) redactReference(conversation.lastMessage);
  for (const meta of state.historyMeta.values()) meta.loading = false;
}

function redactReference(message) {
  if (message?.reference) message.reference = { ...message.reference, available: false, text: '', mediaIds: [] };
}

async function clearSession() {
  accountSettingRequest = null;
  onlineVisibilityRequest = null;
  for(const id of sentenceQueues.keys())clearSentences(id);
  pageHistory?.reset(); homePositions.clear(); conversationOrigin = null; detailController?.abort();
  samePageUI.reset(); chat.reset(); social.reset();
  authEpoch += 1; navigationRevision += 1; streamGeneration += 1; bootstrapOwner += 1; bootstrapRunning = false; historyRequests.clear();
  clearTimeout(reconnectTimer); clearTimeout(draftTimer);cancelDraftPublishing(); clearInterval(heartbeatTimer); streamController?.abort();
  sessionStorage.removeItem(tokenKey);
  state.token = ''; state.me = null; state.connected = false; state.loading = false; state.restoringSession = false; state.view = 'home'; state.tab = 'chats'; state.settingsSection = ''; state.active = null; state.authMode = 'login';
  clearedSequences.clear(); clearVersions.clear(); listActionKeys.clear(); listBusy.clear(); ++listMutationRevision; swipes.close();
  state.friends = []; state.conversations = []; state.requests = { incoming: [], outgoing: [] }; state.drafts.clear(); state.peerDrafts.clear(); state.latest.clear(); state.messages.clear(); state.hasMore.clear(); state.historyMeta.clear(); state.seenMessages.clear(); state.endedConversations.clear(); state.modal = null;
  state.search = ''; state.contactSearch = ''; state.pageError = ''; closeModal(); render();
  bootstrapAgain = false; state.bothPresent = false; state.peerPresent = false; state.composing = false;
}

let modalReturnFocus;
function closeModal() {
  const wasActions = state.modal?.type === 'actions';
  friendSearch?.abort(); state.modal = null; motion.cancelTree(modalRoot); modalRoot.innerHTML = '';
  $('[data-action="open-actions"]')?.setAttribute('aria-expanded', 'false');
  const returnFocus = modalReturnFocus?.isConnected ? modalReturnFocus : wasActions ? $('[data-action="open-actions"]') : null;
  returnFocus?.focus({ preventScroll: true });
}

function openModal(type, data = {}) {
  friendSearch?.abort();
  modalReturnFocus = document.activeElement;
  state.modal = { type, ...data }; renderModal();
}

function renderModal() {
  const modal = state.modal; if (!modal) return;
  if (modal.type === 'actions') {
    const trigger = $('[data-action="open-actions"]');
    const parent = modalRoot.closest('.device').getBoundingClientRect();
    const anchor = trigger?.getBoundingClientRect();
    const top = anchor ? anchor.bottom - parent.top + 8 : 80;
    const right = anchor ? Math.max(10, parent.right - anchor.right) : 16;
    modalRoot.innerHTML = `<div class="home-menu-overlay" data-overlay="true"><section id="home-actions-menu" class="home-actions-menu" role="menu" aria-label="开始新的聊天" style="--menu-top:${top}px;--menu-right:${right}px"><div class="home-menu-items">
      <button type="button" role="menuitem" data-action="create-room">${icon('room')}<span>创建双人房间</span></button>
      <button type="button" role="menuitem" data-action="join-room">${icon('key')}<span>搜索房间</span></button>
      <button type="button" role="menuitem" data-action="find-friend">${icon('userplus')}<span>添加好友</span></button>
    </div></section></div>`;
    trigger?.setAttribute('aria-expanded', 'true');
    motion.overlay(modalRoot, 'menu');
    const menu = $('#home-actions-menu');
    requestAnimationFrame(() => { if (state.modal === modal && menu?.isConnected) $('button', menu)?.focus({ preventScroll: true }); });
    return;
  }
  let title = '', body = '';
  if (modal.type === 'create-room') {
    title = '创建双人房间';
    body = `<p class="modal-description">任一方退出后，双方都无法查看房内内容。</p>
      <form id="create-room-form">
        <label class="field-label" for="room-alias">房内称呼（选填）</label>
        <input class="field" id="room-alias" name="alias" maxlength="20" autocomplete="off" placeholder="房主">
        <div class="inline-error" id="modal-error" role="alert"></div>
        <button class="primary full" type="submit">创建房间</button>
      </form>`;
  } else if (modal.type === 'join') {
    title = '加入双人房间';
    body = `<p class="modal-description">房主确认后进入。任一方退出后，房内内容无法查看。</p>
      <form id="join-form">
        <label class="field-label" for="invite-code">6 位邀请码</label>
        <input id="invite-code" name="inviteCode" class="field code-input" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" minlength="6" required placeholder="000000" autocomplete="off">
        <label class="field-label" for="guest-alias">房内称呼（选填）</label>
        <input class="field" id="guest-alias" name="alias" maxlength="20" autocomplete="off" placeholder="来客">
        <div class="inline-error" id="modal-error" role="alert"></div>
        <button class="primary full" type="submit">申请加入</button>
      </form>`;
  } else if (modal.type === 'invite') {
    title = '邀请此刻想聊的人';
    body = `<p class="modal-description">对方输入邀请码后，由你确认加入。邀请码最长有效10分钟，第二人加入后立即失效。</p><div class="invite-display"><span>双人房间邀请码</span><div class="invite-code">${h(modal.code)}</div></div><p class="invite-note">任一方退出后，本次内容不再保留。<br>短暂离开可在60秒内返回。</p><button class="primary full" data-action="copy-code" data-code="${h(modal.code)}">${icon('copy')}复制邀请码</button>`;
  } else if (modal.type === 'find') {
    title = '添加好友';
    body = `<div class="friend-own-id"><span>我的 Typair ID <span>${h(state.me.username)}</span></span><button type="button" class="text-btn" data-action="copy-my-id">复制 ID</button></div>
      <form id="find-form">
        <label class="search-box">${icon('search')}<input id="find-input" name="typairId" aria-label="完整 Typair ID" placeholder="输入完整 Typair ID" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="40"></label>
        <button type="submit" class="secondary full">搜索</button>
      </form>
      <div class="inline-error" id="modal-error" role="alert"></div><div id="user-results" class="search-results" aria-live="polite"></div>`;
  } else if (modal.type === 'delete-conversation') {
    title = '删除聊天？';
    body = `<p class="modal-description">将清除你这一侧的聊天记录并移出消息列表，好友关系和对方的记录不受影响。</p><button class="danger-btn full" data-action="confirm-delete-conversation" data-id="${h(modal.id)}">删除</button><button class="secondary full" data-action="close-modal" style="margin-top:12px">取消</button>`;
  } else if (modal.type === 'requests') {
    title = '新的朋友';
    body = `<p class="modal-description">接受邀请，拥有随时可以回来的聊天空间。</p><div class="search-results">${state.requests.incoming.length ? `<p class="section-label">收到的申请 · ${state.requests.incoming.length}</p>${state.requests.incoming.map(r => `<div class="request-row">${avatar(r.from)}<div class="row-body"><div class="row-title">${h(r.from.nickname)}</div><div class="row-desc">@${h(r.from.username)}</div></div><div class="request-actions"><button class="tiny-btn" data-action="reject-request" data-id="${h(r.id)}">拒绝</button><button class="tiny-btn accept" data-action="accept-request" data-id="${h(r.id)}">接受</button></div></div>`).join('')}` : '<p class="search-empty">暂时没有新的好友申请。</p>'}${state.requests.outgoing.length ? `<p class="section-label">已发送的申请</p>${state.requests.outgoing.map(r => `<div class="request-row">${avatar(r.to)}<div class="row-body"><div class="row-title">${h(r.to.nickname)}</div><div class="row-desc">@${h(r.to.username)}</div></div><span class="tag gray">${r.status === 'pending' ? '等待回应' : r.status === 'accepted' ? '已接受' : '已拒绝'}</span></div>`).join('')}` : ''}</div><div class="inline-error" id="modal-error" role="alert"></div><button class="secondary full" style="margin-top:18px" data-action="find-friend">${icon('userplus')}寻找好友</button>`;
  } else if (modal.type === 'edit-profile') {
    title = '用喜欢的样子见面';
    body = `<form id="profile-form"><label class="field-label" for="edit-nickname">昵称</label><input class="field" id="edit-nickname" name="nickname" aria-label="修改昵称" value="${h(state.me.nickname)}" maxlength="30" required><label class="field-label">选择头像</label><div class="avatar-choices">${['🌙','☁️','🌷','🪻','🐈','🦊','🐻','🌿','🪐','🌈','✨','💜'].map(a => `<button type="button" class="avatar-choice ${state.me.avatar === a ? 'selected' : ''}" data-action="choose-avatar" data-avatar="${a}" aria-label="头像 ${a}" aria-pressed="${state.me.avatar === a}">${a}</button>`).join('')}</div><label class="field-label" for="edit-avatar">头像文字或表情</label><input class="field" id="edit-avatar" name="avatar" aria-label="头像文字或表情" value="${h(state.me.avatar)}" maxlength="8" required><div class="inline-error" id="modal-error" role="alert"></div><button class="primary full" type="submit" style="margin-top:20px">保存资料 ${icon('check')}</button></form>`;
  } else if (modal.type === 'room-menu') {
    title = '只属于本次的房间';
    body = `<p class="modal-description">本次文字、草稿和附件临时保留，退出后清除。不会进入全局搜索和聊天足迹。短暂离开可在60秒内返回，房间最长24小时。<br><br>当前本地服务使用HTTP，尚无端到端加密；对方仍可能自行记录屏幕内容。</p>${chat.blockEntry()}`;
  } else if (modal.type === 'confirm-end') {
    const pending=state.active?.admission==='pending';
    title = pending ? '取消本次加入？' : '退出并结束本次房间？';
    body = `<p class="modal-description">${pending?'取消后将移除本次加入申请。':'双方将无法继续查看本次内容，邀请码也会失效。断网时先清除本机内容，房间由服务端确认结束或到期清除。'}</p><div class="inline-error" id="modal-error" role="alert"></div><div class="form-actions"><button class="secondary" data-action="close-modal">${pending?'继续等待':'继续聊天'}</button><button class="danger-btn" data-action="end-room">${pending?'取消并退出':'退出并清除'}</button></div>`;
  } else if (modal.type === 'blocked-users') {
    title = '拉黑名单';
    const rows = modal.blocks?.map(({ user }) => `<div class="blocked-user-row"><span>${h(user.nickname)}</span><button type="button" class="text-btn" data-action="unblock-user" data-user-id="${h(user.id)}">解除拉黑</button></div>`).join('');
    body = `${rows || `<p class="modal-description">${modal.blocks ? '暂无拉黑用户。' : '正在读取拉黑名单…'}</p>`}<p class="inline-error" id="modal-error" role="alert"></p>`;
  } else if (modal.type === 'block-user') {
    const isBlocked = modal.blocks?.some(({ user }) => user.id === modal.userId);
    title = modal.name ? '拉黑设置 · ' + h(modal.name) : '拉黑设置';
    const description = isBlocked ? '解除拉黑后，双方可以按现有好友权限继续交流。' :
      '拉黑后，双方不能继续发送消息、共享实时输入或发出邀请。已有正式聊天记录仍可查看。';
    body = `<p class="modal-description">${modal.blocks ? description : '正在读取拉黑状态…'}</p>
      <p class="inline-error" id="modal-error" role="alert"></p><div class="form-actions">
      <button type="button" class="secondary" data-action="close-modal">取消</button>${modal.blocks ?
        isBlocked ? `<button type="button" class="secondary" data-action="unblock-user" data-user-id="${h(modal.userId)}">解除拉黑</button>` :
          '<button type="button" class="danger-btn" data-action="confirm-block">拉黑</button>' : ''}</div>`;
  } else if (modal.type === 'change-password') {
    title = '修改密码';
    body = `<p class="modal-description">修改后，所有设备都需要重新登录。</p><form id="change-password-form">
      <label class="field-label" for="password-current">当前密码</label><input class="field" id="password-current" name="currentPassword" type="password" autocomplete="current-password" maxlength="128" required>
      <label class="field-label" for="password-new">新密码</label><input class="field" id="password-new" name="newPassword" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>
      <label class="field-label" for="password-repeat">确认新密码</label><input class="field" id="password-repeat" name="confirmation" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>
      <p class="inline-error" id="modal-error" role="alert"></p><button class="primary full" type="submit">保存新密码</button></form>`;
  } else if (modal.type === 'close-account') {
    title = '注销账号';
    body = `<p class="modal-description">注销会清理账号资料、好友关系、绑定和登录凭据。对方已收到的正式消息仍可保留。</p>
      <form id="close-account-form"><label class="field-label" for="close-account-id">完整 Typair ID</label>
      <input class="field" id="close-account-id" name="confirmation" autocomplete="off" required>
      <label class="field-label" for="close-account-password">当前密码</label>
      <input class="field" id="close-account-password" name="currentPassword" type="password" autocomplete="current-password" required>
      <p class="inline-error" id="modal-error" role="alert"></p><button class="danger-btn full" type="submit">确认注销账号</button></form>`;
  } else if (modal.type === 'privacy') {
    title = '文字的边界，由你知道';
    body = `<div class="profile-note"><strong>双人房间</strong>本次文字、草稿和附件只在客户端及服务端内存中临时保留，不进入长期聊天数据库和常规备份。任一方退出后，房间结束；离线设备在本地有效期到达时清除，返回前重新核验。后台宽限60秒、邀请码最长10分钟、房间最长24小时。<br><br><strong>好友聊天</strong>正式发送的消息按现有规则保存。实时草稿不会进入聊天历史。<br><br><strong>保护边界</strong>当前本地体验使用HTTP，尚无端到端加密。应用无法阻止对方拍照、截屏或自行记录。旧版本已落盘的房间数据及既有备份尚未物理删除，当前版本封存且不提供访问入口。</div><button class="secondary full" data-action="close-modal">知道了</button>`;
  } else if (modal.type === 'about') {
    title = 'Typair';
    body = `<div style="text-align:center;padding:18px 0"><img class="brand-icon" src="/icon.svg" alt="Typair"></div><p class="modal-description" style="text-align:center">同页书写，从容交流。</p><div class="profile-note">浏览器客户端连接真实账号与即时通讯服务。</div>${releaseConfig.appFilingNumber?`<p class="small-note"><a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">${/-\d+A$/i.test(releaseConfig.appFilingNumber)?'APP备案':'ICP备案'}：${h(releaseConfig.appFilingNumber)}</a></p>`:''}<button class="secondary full" data-action="close-modal">返回</button>`;
  }
  modalRoot.innerHTML = `<div class="modal-overlay" data-overlay="true"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-grab" aria-hidden="true"></div><header class="modal-header"><h2 id="modal-title" tabindex="-1">${title}</h2>${iconButton('close-modal', 'close', '关闭弹窗')}</header>${body}</section></div>`;
  motion.overlay(modalRoot);
  requestAnimationFrame(() => { if (state.modal !== modal) return; const focus = $('input', modalRoot) || $('#modal-title'); focus?.focus({ preventScroll: true }); });
}

function modalError(error) { const node = $('#modal-error'); if (node) node.textContent = apiError(error); else toast(apiError(error)); }

async function loadBlockedUsers(modal) {
  const request = {};
  modal.blockRequest = request;
  try {
    const { blocks } = await api('/safety/blocks');
    if (state.modal === modal && modal.blockRequest === request) { modal.blocks = blocks; renderModal(); }
  } catch (error) {
    if (state.modal === modal && modal.blockRequest === request) modalError(error);
  }
}

function handleBlocksChanged(peerId, blocked) {
  if (blocked && state.active?.peer?.id === peerId) {
    const id = state.active.id;
    if (state.active.type === 'room') {
      purgeRoom(id, '本次房间已结束，本机内容已清除。');
    } else {
      clearSentences(id); state.drafts.delete(id); state.peerDrafts.delete(id);
      detailController?.abort(); ++navigationRevision;
      chat.leave(); state.active = null; state.view = 'home';
      state.bothPresent = false; state.peerPresent = false;
      schedulePresence(); render();
    }
  }
  refreshBootstrap({ quiet: true });
  if (['blocked-users', 'block-user'].includes(state.modal?.type)) loadBlockedUsers(state.modal);
}

async function findUser(query) {
  friendSearch?.abort();
  const results = $('#user-results');
  $('#modal-error').textContent = '';
  if (!query) { results.innerHTML = '<p class="search-empty">请输入完整 Typair ID。</p>'; return; }
  const controller = new AbortController();
  friendSearch = controller;
  results.innerHTML = '<p class="search-empty">正在搜索…</p>';
  try {
    const users = await api(`/users?query=${encodeURIComponent(query)}`, {signal:controller.signal});
    if (controller.signal.aborted || !results.isConnected) return;
    const user = users.find(candidate => candidate.username.toLowerCase() === query.toLowerCase());
    if (!user) { results.innerHTML = '<p class="search-empty">未找到该 Typair ID。</p>'; return; }
    const friend = state.friends.some(f => f.id === user.id);
    const pending = state.requests.outgoing.some(r => r.to.id === user.id && r.status === 'pending');
    const action = friend ? 'chat-friend' : 'request-friend';
    const label = friend ? '聊天' : '添加';
    results.innerHTML = `<div class="request-row">${avatar(user)}<span class="row-body"><span class="row-title">${h(user.nickname)}</span><span class="row-desc">@${h(user.username)}</span></span>${pending ? '<span class="tag gray">已申请</span>' : `<button class="tiny-btn ${friend ? '' : 'accept'}" data-action="${action}" data-id="${h(user.id)}">${label}</button>`}</div>`;
    social.hydrate(results);
  } catch (error) {
    if (!controller.signal.aborted && results.isConnected) { results.replaceChildren(); modalError(error); }
  } finally {
    if (friendSearch === controller) friendSearch = null;
  }
}

async function withBusy(button, callback) {
  const epoch = authEpoch;
  if (button?.disabled) return;
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  try { await callback(); } catch (error) { if (epoch === authEpoch) modalError(error); }
  finally { if (button?.isConnected) { button.disabled = false; button.removeAttribute('aria-busy'); } }
}

function applyHistoryCutoff(id, sequence, version = 0) {
  if (!id || sequence <= (clearedSequences.get(id) || 0) && version <= (clearVersions.get(id) || 0)) return;
  clearedSequences.set(id, Math.max(sequence, clearedSequences.get(id) || 0)); clearVersions.set(id, Math.max(version, clearVersions.get(id) || 0)); historyRequests.set(id, (historyRequests.get(id) || 0) + 1);
  const draft = state.drafts.get(id); if (draft) chat.discardPreview(draft);
  state.latest.delete(id); state.messages.delete(id); state.drafts.delete(id); state.peerDrafts.delete(id); state.historyMeta.delete(id); state.hasMore.delete(id);
  if (state.active?.id === id) {
    chat.recent = chat.recent.filter(message => message.conversationId !== id || message.sequence > sequence);
    challenge.clearChatAlert();
    challenge.draw();
    chat.leave();
  }
}
async function changeConversation(id, action) {
  const operation = id + ':' + action, epoch = authEpoch; if (listBusy.has(operation)) return;
  listBusy.add(operation); ++listMutationRevision;
  if (!listActionKeys.has(operation)) listActionKeys.set(operation, uuid());
  try {
    const result = await api('/conversations/' + encodeURIComponent(id) + '/list-action', {method:'POST',body:{action,clientKey:listActionKeys.get(operation)}});
    if (epoch !== authEpoch) return;
    ++listMutationRevision; applyHistoryCutoff(id, result.clearBeforeSequence, result.clearVersion || 0);
    if (result.hidden) state.conversations = state.conversations.filter(c => c.id !== id);
    else { const row = state.conversations.find(c => c.id === id); if (row) { row.markedUnread = result.markedUnread; if (action === 'read') row.unreadCount = 0; else if (action === 'unread') row.unreadCount = Math.max(1,row.unreadCount || 0); } }
    listActionKeys.delete(operation); if (state.view === 'home') render();
  } finally { if (epoch === authEpoch) listBusy.delete(operation); }
  await refreshBootstrap({quiet:true});
}

async function markReadFromBadge(id) {
  const epoch = authEpoch;
  try {
    await changeConversation(id, 'read');
  } catch (error) {
    if (epoch !== authEpoch) return;
    if (state.view === 'home' && state.tab === 'chats') render();
    toast(apiError(error));
  }
}

async function handleAction(button) {
  const action = button.dataset.action === 'back-live' && state.active?.status === 'ended' ? 'back-home' : button.dataset.action;
  if (action === 'same-page-inbox') { closeModal(); samePageUI.open(); return; }
  if (['back-home','back-live','show-history'].includes(action)) chat.closeModal(false);
  const epoch = authEpoch, navigation = navigationRevision;
  const current = () => epoch === authEpoch;
  const samePage = () => current() && navigation === navigationRevision;
  if (action === 'auth-mode') {
    if (state.authBusy) return;
    const username = $('#username')?.value || '';
    state.authMode = button.dataset.mode; renderAuth(); animatePage();
    $('#username').value = username;
    $('.auth-page').focus({ preventScroll: true });
    return;
  }
  if (action === 'toggle-auth-password') {
    const input = document.getElementById(button.dataset.target);
    if (!input?.closest('#auth-form')) return;
    const from = input.selectionStart, to = input.selectionEnd;
    const visible = input.type === 'password'; input.type = visible ? 'text' : 'password';
    button.setAttribute('aria-label', `${visible ? '隐藏' : '显示'}${input.id === 'confirm-password' ? '确认密码' : '密码'}`);
    button.setAttribute('aria-pressed', String(visible)); button.innerHTML = icon(visible ? 'eye' : 'eye-off');
    input.focus({ preventScroll: true });
    if (from !== null) input.setSelectionRange(from, to);
    return;
  }
  if (state.active?.type === 'room' && (['back-home','tab','chat-friend','create-room'].includes(action) || action === 'open-conversation' && button.dataset.id !== state.active.id)) { openModal('confirm-end'); return; }
  if(action==='toggle-room-sharing'){if(state.active?.type!=='room'||state.active.admission==='pending')return;const draft=getDraft();draft.private=!draft.private;cancelDraftPublishing();updateLive();await schedulePresence();if(!draft.private&&state.bothPresent)syncDraft();return;}
  if (action === 'retry-room') { await verifyPrivateRoom(); return; }
  if (action === 'end-room') { await endPrivateRoom(); return; }
  if (action === 'create-room') { await requirePrivateRooms();if(samePage())openModal('create-room'); return; }
  if (action === 'accept-room-request' || action === 'decline-room-request') {
    const id=state.active?.id; if(!isPrivateRoom(id))return;
    await withBusy(button, async()=>{ await api(`/conversations/${id}/admission`,{method:'POST',body:{requestId:button.dataset.request,accepted:action==='accept-room-request'}}); if(state.active?.id===id)await refreshBootstrap({quiet:true}); }); return;
  }
  if (action === 'close-modal') { closeModal(); return; }
  if (action === 'clear-name-search') {
    const input = button.parentElement.querySelector('input');
    input.value = '';
    updateNameSearch(input);
    input.focus({ preventScroll: true });
    return;
  }
  if (action === 'tab') {
    if (!validHomeTab(button.dataset.tab) || state.view === 'home' && state.tab === button.dataset.tab) return;
    rememberHome(); detailController?.abort(); navigationRevision += 1; closeModal(); social.closeEditor(); state.view = 'home'; state.tab = button.dataset.tab; state.settingsSection = ''; state.active = null; state.bothPresent = false; state.peerDrafts.clear(); social.cancel(); schedulePresence(); render(); return;
  }
  if (action === 'open-settings') {
    if (state.view !== 'social' || social.pageId !== state.me?.id) return;
    navigationRevision++; social.cancel(); state.view = 'settings'; state.settingsSection = '';
    render(); $('#settings-back')?.focus({preventScroll:true});
    return;
  }
  if (action === 'settings-section' || action === 'settings-back') {
    if (state.view !== 'settings') return;
    const previous = state.settingsSection;
    const section = action === 'settings-section' ? button.dataset.section : '';
    if (action === 'settings-back' && !previous) {
      navigationRevision++; state.view = 'social'; social.render();
      $('[data-action="open-settings"]')?.focus({preventScroll:true});
      return;
    }
    if (section === previous || section && !settingsCategory(section)) return;
    navigationRevision++;
    state.settingsSection = section;
    render();
    $(section ? '#settings-back' : `#settings-category-${previous}`)?.focus({preventScroll:true});
    return;
  }
  if (action === 'clear-reference') { const draft=getDraft();if(draft.sending)return;draft.reference=null;draft.pendingId=null;draft.error='';$('.draft-reference')?.remove();updateLive();return; }
  if (action === 'conversation-delete') { swipes.close(); openModal('delete-conversation', {id:button.dataset.id}); return; }
  if (action === 'conversation-read' || action === 'conversation-hide' || action === 'confirm-delete-conversation') {
    const mode = action === 'conversation-read' ? button.dataset.mode : action === 'conversation-hide' ? 'hide' : 'delete';
    swipes.close(); await changeConversation(button.dataset.id, mode); if (samePage() && state.modal?.type === 'delete-conversation') closeModal(); return;
  }
  if (action === 'open-actions') { if (state.modal?.type === 'actions') closeModal(); else openModal('actions'); return; }
  if (action === 'find-friend') { if (state.modal?.type === 'actions') closeModal(); openModal('find'); return; }
  if (action === 'friend-requests') { openModal('requests'); return; }
  if (action === 'join-room') {await requirePrivateRooms();if(!samePage())return;if (state.modal?.type === 'actions') closeModal(); openModal('join'); return; }
  if (action === 'edit-profile') { await social.action({dataset:{socialAction:'edit-profile'}}); return; }
  if (action === 'privacy' || action === 'about') { social.closeEditor(); openModal(action); return; }
  if (action === 'close-account') { openModal(action); return; }
  if (action === 'blocked-users') { openModal(action); await loadBlockedUsers(state.modal); return; }
  if (action === 'block-user') {
    chat.closeModal();
    openModal(action, { userId: button.dataset.userId, name: button.dataset.userName });
    await loadBlockedUsers(state.modal); return;
  }
  if (action === 'confirm-block' || action === 'unblock-user') {
    const modal = state.modal, blocked = action === 'confirm-block';
    if (!modal || !['block-user', 'blocked-users'].includes(modal.type) || blocked && modal.type !== 'block-user') return;
    const userId = blocked ? modal.userId : button.dataset.userId;
    const epoch = authEpoch;
    await withBusy(button, async () => {
      await api('/safety/blocks', { method: 'POST', body: { userId, blocked } });
      if (epoch !== authEpoch) return;
      if (state.modal === modal && modal.type === 'block-user') closeModal();
      toast(blocked ? '已拉黑，可在拉黑名单中解除。' : '已解除拉黑。');
      handleBlocksChanged(userId, blocked);
    });
    return;
  }
  if (action === 'change-password') { openModal('change-password'); return; }
  if (action === 'presence-mode') {
    if (!state.me || accountSettingRequest) return;
    const mode = button.dataset.mode;
    if (!['online','invisible','dnd'].includes(mode) || mode === presenceMode(state.me)) return;
    const request = {};
    accountSettingRequest = request;
    try {
      await withBusy(button, async () => {
        const profile = await api('/social/profile', {method:'POST', body:{presenceMode:mode}});
        if (!current()) return;
        state.me = {...state.me, presenceMode:profile.user.presenceMode};
        ++accountPresenceEpoch;
        if (state.view === 'settings') render();
        updateConnection();
        refreshBootstrap({quiet:true});
      });
    } finally {
      if (accountSettingRequest === request) accountSettingRequest = null;
    }
    return;
  }
  if (action === 'scroll-letter') { $(`#group-${button.dataset.letter}`)?.scrollIntoView({ block: 'start', behavior: motion.sync() ? 'smooth' : 'instant' }); return; }
  if (action === 'back-home') { detailController?.abort(); navigationRevision += 1; if (conversationOrigin?.view === 'social') { state.active = null; state.view = 'social'; state.bothPresent = false; state.peerDrafts.clear(); conversationOrigin = null; schedulePresence(); social.render(); social.refresh(); return; } state.view = 'home'; state.active = null; state.peerDrafts.clear(); state.bothPresent = false; schedulePresence(); render(); refreshBootstrap({ quiet: true }); return; }
  if (action === 'open-conversation') { closeModal(); await openConversation(button.dataset.id); return; }
  if (action === 'show-history') {
    closeModal(); if (!state.active || state.active.admission==='pending') return; navigationRevision += 1; state.view = 'history'; state.bothPresent = false; state.peerDrafts.delete(state.active.id); schedulePresence(); render();
    try { await loadHistory(false, { latest: true }); } catch (error) { toast(`历史加载失败：${apiError(error)}`); }
    return;
  }
  if (action === 'back-live') { navigationRevision += 1; state.view = 'live'; state.bothPresent = false; render(); await schedulePresence(); return; }
  if (action === 'history-latest') { await loadHistory(false, { latest: true }); return; }
  if (action === 'retry-history') { const meta = historyState(); await loadHistory(false, meta.targetId ? { around: meta.targetId, locate: true } : { latest: true }); return; }
  if (action === 'room-menu') { openModal('room-menu'); return; }
  if (action === 'confirm-end') { openModal('confirm-end'); return; }
  if (action === 'invite-code') { if (state.active?.inviteCode) openModal('invite', { code: state.active.inviteCode }); return; }
  if(action==='send'){if(getDraft().sent){chat.nextSentence();}else{await submitMessage();}return;}
  if (action === 'emoji') { const tray = $('#emoji-tray'); if (tray) { tray.hidden = !tray.hidden; button.setAttribute('aria-expanded', String(!tray.hidden)); } return; }
  if (action === 'insert-emoji') {
    const input = $('#draft-input'); const d = getDraft(); if (!input || d.sending) return;
    resetSentText(input);
    const from = input.selectionStart ?? input.value.length; const to = input.selectionEnd ?? from;
    const text = input.value.slice(0, from) + button.dataset.emoji + input.value.slice(to);
    if (text.length > 4000) return; input.value = text; editDraft(text); input.focus(); input.setSelectionRange(from + button.dataset.emoji.length, from + button.dataset.emoji.length); return;
  }
  if (action === 'choose-avatar') {
    const field = $('#edit-avatar'); if (field) field.value = button.dataset.avatar;
    modalRoot.querySelectorAll('.avatar-choice').forEach(b => { b.classList.toggle('selected', b === button); b.setAttribute('aria-pressed', String(b === button)); }); return;
  }
  if (action === 'retry-session') { await start(); return; }
  if (action === 'retry-bootstrap') { state.pageError = ''; state.loading = true; render(); await refreshBootstrap(); if (state.me && !state.connected) connectStream(); return; }
  await withBusy(button, async () => {
    if (action === 'create-room') {
      const conversation = await api('/rooms', { method: 'POST', body: {} }); if (!samePage()) return; closeModal(); await refreshBootstrap({ quiet: true }); if (!samePage()) return; if (await openConversation(conversation.id)) openModal('invite', { code: conversation.inviteCode });
    } else if (action === 'copy-code') {
      const code = button.dataset.code;
      try { await navigator.clipboard.writeText(code); toast(`邀请码 ${code} 已复制`); }
      catch { toast(`请手动复制邀请码：${code}`); }
    } else if (action === 'copy-my-id') {
      const id = state.me.username;
      try { await navigator.clipboard.writeText(id); if (current()) toast('Typair ID 已复制，让朋友在「添加好友」中搜索这个账号。'); }
      catch { if (current()) toast(`我的 Typair ID：${id}，可以在页面上选中复制。`); }
    } else if (action === 'chat-friend') {
      const conversation = await api('/conversations/friend', { method: 'POST', body: { userId: button.dataset.id } }); if (!samePage()) return; closeModal(); await openConversation(conversation.id); if (current()) refreshBootstrap({ quiet: true });
    } else if (action === 'request-friend') {
      await api('/friends/requests', { method: 'POST', body: { userId: button.dataset.id } });
      if (!current()) return;
      if (button.isConnected) {
        button.insertAdjacentHTML('afterend', '<span class="tag gray">已申请</span>');
        button.remove();
      }
      await refreshBootstrap({ quiet: true });
      if (current()) toast('好友申请已送达，等对方回应吧。');
    } else if (action === 'accept-request' || action === 'reject-request') {
      await api(`/friends/requests/${encodeURIComponent(button.dataset.id)}/${action === 'accept-request' ? 'accept' : 'reject'}`, { method: 'POST', body: {} });
      if (!current()) return; await refreshBootstrap({ quiet: true }); if (!current()) return; if (state.modal?.type === 'requests') renderModal(); toast(action === 'accept-request' ? '已经成为好友，可以开始聊天了。' : '已拒绝这次好友申请。');
    } else if (action === 'load-more') { await loadHistory(true);
    } else if (action === 'load-newer') { await loadHistory(false, { newer: true, preserve: true });
    } else if (action === 'logout') {
      navigationRevision += 1;
      const token = state.token;
      const revocation = api('/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: {} }).then(() => true, () => false);
      // Local logout and pixel removal must not wait for a disconnected server.
      // Closing the SSE also removes this page's live presence on the server.
      await clearSession();
      const loggedOutEpoch = authEpoch;
      toast('已退出此设备，正在撤销服务端会话。');
      revocation.then(remoteRevoked => {
        if (authEpoch !== loggedOutEpoch || state.token) return;
        toast(remoteRevoked ? '已退出登录。' : '已清除当前设备的登录信息；服务暂不可达，远端会话将按有效期失效。');
      });
    }
  });
}

document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (button) { event.preventDefault(); handleAction(button).catch(error => toast(apiError(error))); }
  else if (event.target.matches('[data-overlay]')) closeModal();
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (!['auth-form','change-password-form','close-account-form','create-room-form','join-form','find-form','profile-form'].includes(form.id)) return;
  event.preventDefault();
  if (!form.reportValidity()) return;
  const values = Object.fromEntries(new FormData(form));
  const submit = $('button[type="submit"]', form);
  if (form.id === 'auth-form') {
    if (state.authBusy) return;
    if (state.authMode === 'register' && values.password !== values.confirmPassword) {
      $('#auth-error').textContent = '两次输入的密码不一致';
      $('#confirm-password').setAttribute('aria-invalid', 'true');
      $('#confirm-password').focus();
      return;
    }
    const mode = state.authMode;
    const payload = { username: values.username, password: values.password, ...(mode === 'register' ? { nickname: values.nickname } : {}) };
    const epoch = authEpoch;
    state.authBusy = true;
    form.setAttribute('aria-busy', 'true');
    const modeButtons = [...app.querySelectorAll('[data-action="auth-mode"]')];
    modeButtons.forEach(button => { button.disabled = true; });
    form.querySelectorAll('input').forEach(input => { input.readOnly = true; });
    withBusy(submit, async () => {
      $('#auth-error').textContent = '';
      try {
        const result = await api(mode === 'register' ? '/auth/register' : '/auth/login', { method: 'POST', body: payload });
        if (epoch !== authEpoch) return;
        // Fade only after the service accepts the credentials. Keep the real
        // form mounted while waiting; no copied credentials or minimum delay.
        const outgoing = motion.animate($('.auth-body'), [{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-6px)'}], {duration:140,fill:'forwards'});
        if (outgoing) await outgoing.finished.catch(() => {});
        if (epoch !== authEpoch) return;
        state.token = result.token; state.me = result.user; state.loading = true; sessionStorage.setItem(tokenKey, result.token); authEpoch += 1; render();
        await openSession();
      } catch (error) { if (epoch !== authEpoch) return; const node = $('#auth-error'); if (node) node.textContent = apiError(error); else toast(apiError(error)); }
      finally {
        state.authBusy = false;
        form.removeAttribute('aria-busy');
        modeButtons.forEach(button => { button.disabled = false; });
        form.querySelectorAll('input').forEach(input => { input.readOnly = false; });
      }
    });
  } else if (form.id === 'change-password-form') {
    const { currentPassword, newPassword, confirmation } = values;
    if (newPassword !== confirmation) { $('#modal-error').textContent = '两次输入的新密码不一致'; $('#password-repeat').focus(); return; }
    const epoch = authEpoch;
    withBusy(submit, async () => {
      await api('/account/password', {method:'POST', body:{currentPassword,newPassword}});
      if (epoch === authEpoch) await clearSession();
      if (!state.token) toast('密码已修改，请重新登录。');
    });
  } else if (form.id === 'close-account-form') {
    if (!confirm('确定注销账号？此操作无法撤销。')) return;
    const epoch = authEpoch;
    withBusy(submit, async () => {
      await api('/account/close', { method: 'POST', body: values });
      if (epoch === authEpoch) await clearSession();
    });
  } else if (form.id === 'create-room-form') {
    const epoch=authEpoch, modal=state.modal; withBusy(submit,async()=>{
      const result=await api('/rooms',{method:'POST',body:{privacyVersion:1,alias:values.alias||''}});
      if(epoch!==authEpoch || state.modal!==modal){api(`/conversations/${result.id}/end`,{method:'POST',body:{}}).catch(()=>{});return;}
      closeModal();await refreshBootstrap({quiet:true});if(epoch!==authEpoch)return;
      if(await openConversation(result.id))openModal('invite',{code:result.inviteCode});
    });
  } else if (form.id === 'join-form') {
    const epoch = authEpoch, navigation = navigationRevision, roomMutation=listMutationRevision, joinModal=state.modal;
    withBusy(submit, async () => {
      const result = await api('/rooms/join', { method: 'POST', body: { privacyVersion:1,inviteCode: values.inviteCode.trim(), alias:values.alias||'' } }); if(epoch!==authEpoch||navigation!==navigationRevision||state.modal!==joinModal){if(epoch===authEpoch)api(`/conversations/${result.id}/end`,{method:'POST',body:{}}).catch(()=>{});return;} if(state.endedConversations.has(result.id)){if(roomMutation!==listMutationRevision)return;state.endedConversations.delete(result.id);} if (epoch !== authEpoch || navigation !== navigationRevision) return; closeModal(); await refreshBootstrap({ quiet: true }); if (epoch !== authEpoch || navigation !== navigationRevision) return; if (await openConversation(result.id)) toast('已申请加入，等待房主确认。');
    });
  } else if (form.id === 'find-form') findUser(values.typairId.trim());
  else if (form.id === 'profile-form') { const epoch = authEpoch, modal = state.modal; withBusy(submit, async () => {
    const updated = await api('/me', { method: 'PATCH', body: { nickname: values.nickname.trim(), avatar: values.avatar.trim() } });
    if (epoch !== authEpoch) return; state.me = updated; if (state.modal === modal) closeModal(); render(); toast('新的样子，已经保存。');
  }); }
});

document.addEventListener('change', async event => {
  const select = event.target;
  if (select.id !== 'settings-online-visibility' || onlineVisibilityRequest) return;
  const value = select.value;
  if (!onlineVisibilityOptions.some(([option]) => option === value)) return;
  const epoch = authEpoch;
  const request = {value};
  onlineVisibilityRequest = request;
  select.disabled = true;
  try {
    const updated = await api('/social/profile', {method:'POST', body:{visibility:{online:value}}});
    if (epoch !== authEpoch) return;
    for (const profile of [social.ownProfile, social.profile]) {
      if (profile?.user.id === updated.user.id) profile.visibility.online = updated.visibility.online;
    }
  } catch (error) {
    if (epoch === authEpoch) toast(apiError(error));
  } finally {
    if (onlineVisibilityRequest === request) {
      onlineVisibilityRequest = null;
      if (state.view === 'settings' && state.settingsSection === 'status') render();
    }
  }
});

document.addEventListener('input', event => {
  const input = event.target;
  if (input.closest('#auth-form')) {
    $('#auth-error').textContent = '';
    $('#confirm-password')?.removeAttribute('aria-invalid');
  }
  if (input.id === 'chat-search' || input.id === 'contact-search') { if (!event.isComposing) updateNameSearch(input); }
  else if (input.id === 'find-input') {
    friendSearch?.abort();
    $('#user-results').replaceChildren();
    $('#modal-error').textContent = '';
  }
  else if (input.id === 'draft-input') { if (!state.composing && !event.isComposing) editDraft(input.value); }
  else if (input.id === 'invite-code') input.value = input.value.replace(/\D/g, '').slice(0, 6);
});

document.addEventListener('beforeinput', event => {
  // Every submitted sentence already left the editor; preserve native insertion and IME state.
});
document.addEventListener('compositionstart', event => {
  if (event.target.id === 'draft-input') { state.composing = true; }
});
document.addEventListener('compositionend', event => {
  if (event.target.id === 'draft-input') { state.composing = false; editDraft(event.target.value); }
  if (event.target.id === 'chat-search' || event.target.id === 'contact-search') updateNameSearch(event.target);
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && state.modal) { closeModal(); return; }
  const settingsBack = event.key === 'Escape' && !event.defaultPrevented && $('#settings-back');
  if (settingsBack && !samePageUI.sheet) {
    event.preventDefault(); settingsBack.click(); return;
  }
  if (state.modal?.type === 'actions' && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    const items = [...modalRoot.querySelectorAll('[role="menuitem"]')];
    const index = items.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    event.preventDefault(); items[next]?.focus(); return;
  }
  if (event.key === 'Tab' && state.modal) {
    const focusables = [...modalRoot.querySelectorAll('button:not(:disabled),input,textarea,a[href]')];
    const first = focusables[0], last = focusables.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
  if (event.target.id === 'draft-input' && event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) { event.preventDefault(); submitMessage(); }
});

document.addEventListener('visibilitychange', () => {
  if (!state.me) return;
  if (document.hidden) {
    state.bothPresent=false; if(state.active)state.peerDrafts.delete(state.active.id);
    if(state.active?.type==='room'){closeModal();++roomVerification;roomCover(true,'内容已遮蔽，短暂离开后可在有效期内返回。');chat.cancelRecording();chat.pauseAudio();chat.closeModal(false);chat.viewer.close(false);}
    schedulePresence();updateLive();
  } else {
    if(state.active?.type==='room')verifyPrivateRoom();else schedulePresence();
    if(state.connected && challenge.id)challenge.refresh();
    if(!state.connected)connectStream();
  }
});
window.addEventListener('pagehide', () => {
  if (!state.token) return;
  if(state.active?.type==='room')roomCover(true);
  fetch('/api/presence', { method: 'POST', headers: { Authorization: `Bearer ${state.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId, conversationId: null, view: 'away', revision: ++presenceRevision }), keepalive: true }).catch(() => {});
  streamController?.abort();
});
window.addEventListener('pageshow', event => { if (event.persisted && state.token) {if(state.active?.type==='room'){roomCover(true);verifyPrivateRoom();}connectStream();} });
window.addEventListener('online', () => { if(state.token)flushRoomEnds();if (state.token && !state.connected) connectStream(); });
window.addEventListener('offline', () => { state.connected = false; state.bothPresent = false; state.peerDrafts.clear(); updateConnection(); });

function updateClock() { $('#clock').textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }); }
updateClock(); setInterval(updateClock, 30000);

const samePageUI = new SamePageUI({state,api,escape:h,toast,clientId,uuid,openConversation,navigationKey:()=>navigationRevision,dismissMenus:()=>{closeModal();chat.closeModal(false);}});
const challenge = new SentenceChallenge({root:app,state,api,clientId,toast,messageLabel,recent:()=>chat.recent,
  onMode: open => {
    if (open) { chat.closePicker(); chat.closeModal(false); chat.clearEffects(); }
  },
  onPresence: () => { schedulePresence().then(() => { if (!challenge.open) syncDraft(); }); },
  showRules: start => {
    chat.openModal('一起扩写','<p class="small-note">用左右箭头选位置。两个人轮流补 1～2 个汉字，达到 30 字就通关。</p><button type="button" class="primary full" id="challenge-rules-start">开始</button>');
    $('#challenge-rules-start').addEventListener('click', () => { chat.closeModal(false); start(); });
  }
});

const chat = new ChatUI({
  state, app, api, challenge, acceptMessage: message => applyMessage(message,false), escape:h, avatar, icon, uuid, toast, motion, clientId, getDraft, latestFor, editDraft, schedulePresence, syncDraft, scheduleDraft:deferDraft, refreshHistory,
  sentencePreview, retrySentence, editFailedSentence, cancelSentenceEdit,
  isQueuedMedia:id=>[...sentenceQueues.values()].some(queue=>queue.some(item=>item.snapshot.attachments?.some(media=>media.id===id))),
  backToLive: async () => { state.view='live'; render(); await schedulePresence(); },
  locate: (id,query='') => openConversation(state.active.id, {history:true,messageId:id,query}),
  locateDay: day => loadHistory(false,{day,locate:true}),
  updateMessage(message) {
    const id=message.conversationId, rows=state.messages.get(id); if(rows){const i=rows.findIndex(m=>m.id===message.id);if(i>=0)rows[i]=message;}
    const latest=state.latest.get(id);if(latest?.get(message.senderId)?.id===message.id)latest.set(message.senderId,message);
    const i=chat.recent.findIndex(m=>m.id===message.id);if(i>=0)chat.recent[i]=message;
  }
});

new ChatNavigation({root:app,state,blocked:()=>!!(chat.modal||chat.picker||chat.viewer.active||chat.drag.active||state.composing),navigate:direction=>{
  const target=chatSwipeAction(state.view,direction),action=target==='history'?'show-history':target==='leave'?'back-home':target==='live'?'back-live':'';
  if(action){document.activeElement?.blur();handleAction({dataset:{action}}).catch(error=>toast(apiError(error)));}
}});

const social = new ProfileUI({
  state, app, api, escape:h, avatar, icon, uuid, toast, motion, animatePage, openConversation, renderApp:render, refreshBootstrap, closeBaseModal:closeModal, navigationKey:()=>navigationRevision,
  away(){rememberHome();navigationRevision++;state.view='social';state.active=null;state.bothPresent=false;state.peerDrafts.clear();schedulePresence();},
  home(tab='chats'){navigationRevision++;state.view='home';state.tab=validHomeTab(tab)?tab:'chats';state.active=null;state.bothPresent=false;state.peerDrafts.clear();schedulePresence();render();},
  setReference(id,reference,text){const d=getDraft(id);d.reference=reference;d.text=text;d.sent=false;d.pendingId=null;d.error='';}
});

new HomeNavigation({root:app,state,swipes,blocked:()=>!!(state.modal||social.modal||social.viewer.active||social.crop),navigate:target=>{
  document.activeElement?.blur();
  if(target==='profile')social.show('profile',state.me.id).catch(error=>toast(apiError(error)));
  else handleAction({dataset:{action:'tab',tab:target}}).catch(error=>toast(apiError(error)));
}});

pageHistory = new PageHistory({
  closeOverlay(route){
    if (samePageUI.sheet) { samePageUI.close(); return true; }
    if(social.viewer.active){social.viewer.close();return true;}
    if(social.crop){social.closeCrop();return true;}
    if(social.modal?.profileSubview){social.profileEditing.overview(social.modal.draft);return true;}
    if(social.modal){social.closeEditor();return true;}
    if(state.modal){closeModal();return true;}
    if(state.active?.type==='room' && route.conversationId!==state.active.id){openModal('confirm-end');return true;}return false;
  },
  async restore(route){
    rememberHome();
    detailController?.abort();social.cancel();closeModal();social.closeEditor(false);navigationRevision++;
    if(route.view==='home'){
      state.view='home';state.tab=validHomeTab(route.tab)?route.tab:'chats';
      state.settingsSection = '';
      state.active=null;state.bothPresent=false;state.peerDrafts.clear();schedulePresence();render();
      return;
    }
    if(route.view==='settings'){
      const previous = state.settingsSection;
      state.view = 'settings'; state.active = null;
      state.settingsSection = settingsCategory(route.settingsSection) ? route.settingsSection : '';
      render(); $(state.settingsSection ? '#settings-back' : `#settings-category-${previous}`)?.focus({preventScroll:true});
      return;
    }
    if(route.view==='social'){
      state.active=null;
      if (state.view === 'settings' && social.pageId === route.profileId && social.profile) {
        state.view = 'social'; social.render(); $('[data-action="open-settings"]')?.focus({preventScroll:true});
      } else await social.show('profile',route.profileId);
      return;
    }
    if(state.conversations.some(conversation=>conversation.id===route.conversationId))await openConversation(route.conversationId,{history:route.view==='history'});
  }
});

async function start() {
  state.token=sessionStorage.getItem(tokenKey)||'';
  if (!state.token) { state.loading = false; render(); return; }
  state.restoringSession = true; state.pageError = ''; render();
  const epoch = authEpoch;
  try {
    const user = await api('/me'); if (epoch !== authEpoch) return; state.me = user; await openSession();
  } catch (error) {
    if (epoch !== authEpoch) return;
    if (error.status === 401) { await clearSession(); toast('请登录，打开你的交流空间。'); }
    else { state.loading = false; state.pageError = apiError(error); }
  } finally {
    if (epoch === authEpoch) { state.restoringSession = false; render(); }
  }
}
async function openSession() {
  const epoch = authEpoch;
  await refreshBootstrap();
  if (epoch === authEpoch && state.token) connectStream();
}
fetch('/release-config.json',{cache:'no-store'}).then(response=>response.ok?response.json():null).then(config=>{if(config)releaseConfig=config;}).catch(()=>{});
start();
