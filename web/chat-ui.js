import {sentenceStatus} from './continuous-send.js';
import {LiveWriting} from './live-writing.js';
import {markedHTML,textSelection,toggleMark,normalizeMarks,rebaseMarks,MAX_MARKS} from './text-marks.js';
import {validLocation,locationCoordinates,locationMapURL} from './chat-location.js';
import {historyImageSize,historyDay} from './history-paper.js';
import {HistoryInteraction} from './history-interaction.js';
import { STICKERS, STICKER_PACKS, stickerOf, stickerAsset, stickerThumbnail, stickerLabel } from './chat-catalog.js';
import { StickerReveal, revealRegion } from './sticker-reveal.js';
import { StickerDrag, stickerStage, stickerFrame, safeStickerPoint } from './sticker-drag.js';
import { PrivateMediaCache } from './private-media-cache.js';
import { MediaViewer } from './media-viewer.js';
import { VoiceRecorder } from './voice-recorder.js';

const $ = (selector, node = document) => node.querySelector(selector);
const all = (selector, node = document) => [...node.querySelectorAll(selector)];
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
export function deleteGrapheme(text, start, end) {
  if (start !== end) return { text: text.slice(0, start) + text.slice(end), cursor: start };
  const segments = [...segmenter.segment(text.slice(0, start))];
  const from = segments.at(-1)?.index ?? 0;
  return { text: text.slice(0, from) + text.slice(end), cursor: from };
}
export function messageLabel(message) {
  return message?.text || (message?.stickerId ? `[贴纸] ${stickerLabel(message.stickerId)}` : message?.kind === 'image' ? '[图片]' : message?.kind === 'voice' ? '[语音]' : message?.kind==='location'?'[位置]':'');
}
export const hasDraftContent = draft => !!(draft.text || draft.stickerId || draft.attachments?.length || draft.voiceBlob || draft.preparingAttachments || draft.reply || draft.reference);

export class ChatUI {
  constructor(bridge) {
    Object.assign(this, bridge);
    this.prefs = { writerFont:'hand',writerInk:'purple',readerFont:'original',layout: 'paper', favoriteEmoji: [], recentEmoji: [], favoriteStickers: [], recentStickers: [], stickerPack: 'jelly' };
    this.writing=new LiveWriting(this.motion);
    this.reveal = new StickerReveal({motion:this.motion,escape:value=>this.h(value),onInteract:(action,slot)=>this.interact(action,slot),haptic:()=>this.haptic()});
    this.placedSends = new Map();this.localPlacedEffects=new Set();
    this.drag = new StickerDrag({
      current:()=>this.current(),picker:()=>this.picker||'stickers',
      allowed:()=>this.state.view==='live'&&this.state.active?.status==='active'&&!!this.state.active.peer&&this.state.connected&&!this.state.composing&&!this.getDraft().sending&&[...this.placedSends.values()].filter(a=>a.conversationId===this.state.active.id).length<4,
      closeOverlay:()=>this.closeModal(false),hidePicker:()=>this.hidePickerForDrag(),finishPicker:()=>this.finishPickerDrag(),
      restorePicker:panel=>{this.picker=panel;this.renderPicker();$('#live-surface')?.classList.add('is-editing');},
      onPickup:sourceId=>{if(sourceId)this.reveal.hold(sourceId);},haptic:()=>this.haptic(),send:(id,point,sourceId)=>sourceId?this.returnSticker(id,point,sourceId):this.placeSticker(id,point)
    });
    this.picker = ''; this.selection = [0, 0];
    this.expressions = []; this.codewords = []; this.recent = []; this.generation = 0;
    this.cache = new PrivateMediaCache({ token: () => this.state.token, path: id => `/api/chat/media/${encodeURIComponent(id)}`, maxBytes: 24 * 1024 * 1024 });
    this.thumbnails = new PrivateMediaCache({ token: () => this.state.token, path: id => `/api/chat/media/${encodeURIComponent(id)}?edge=256`, maxBytes: 8 * 1024 * 1024, maxEntries: 48 });
    this.viewer = new MediaViewer({ container: this.app.closest('.device'), load: id => this.cache.get(id), session: () => this.state.token, motion: this.motion });
    this.recorder = new VoiceRecorder(seconds => { const node = $('#chat-record-time'); if (node) node.textContent = `正在录音 ${seconds}s / 60s`; }, () => this.stopRecording());
    this.historyInteraction=new HistoryInteraction({root:this.app,allowed:()=>this.state.view==='history'&&!this.modal&&!this.viewer.active,open:id=>this.historyMenu(id)});
    this.refreshSerial = 0; this.uploadSerial = 0; this.peerFollowing=true;this.peerScrollTarget=null;this.peerFollowFrame=null;
    document.addEventListener('click', event => {
      const button = event.target.closest('button[data-chat]');
      if (!button || button.disabled) return;
      event.preventDefault(); const current=this.current(),owner=this.modal;
      this.action(button).catch(error => { if(current()&&(!owner||owner===this.modal))this.toast(error.message); });
    });
    document.addEventListener('pointerdown', event => {
      if (event.target.closest('[data-action=send],[data-chat=retry-sentence],[data-chat=cancel-sentence-edit],[data-chat=insert],[data-chat=delete-emoji],[data-chat=favorite-emoji],[data-chat=pen],[data-chat=mark],[data-chat=mark-undo],[data-chat=pen-close]')) event.preventDefault();
    });
    document.addEventListener('selectionchange', () => this.captureSelection());
    document.addEventListener('focusin', event => {
      if (event.target.id === 'draft-input' && this.drag.active) { event.target.blur(); return; }
      if (event.target.id === 'draft-input') { this.captureSelection(); if (this.picker) this.closePicker(); $('#live-surface')?.classList.add('is-editing'); }
    });
    document.addEventListener('focusout', event => {
      if (event.target.id === 'draft-input') requestAnimationFrame(() => { this.captureSelection(true); if (!this.picker && document.activeElement?.id !== 'draft-input' && !document.body.classList.contains('chat-keyboard')) $('#live-surface')?.classList.remove('is-editing'); });
    });
    document.addEventListener('input', event => {this.input(event);if(event.target.id==='draft-input')this.renderOwnMarks();});
    document.addEventListener('compositionend', event => { if (event.target.id === 'chat-search-local') this.input({target:event.target}); });

    document.addEventListener('keydown', event => {
      if (this.modal) {
        if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); this.closeModal(); }
        if (event.key === 'Tab') {
          const nodes = all('button:not(:disabled),input,select,[tabindex="0"]', this.modal).filter(n => !n.hidden);
          if (!this.modal.contains(document.activeElement)) { event.preventDefault(); nodes[0]?.focus(); }
          else if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus(); }
          else if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0]?.focus(); }
        }
      } else if(event.key==='Escape'&&$('#writing-pen-tools')?.hidden===false){event.preventDefault();event.stopImmediatePropagation();this.penOpen=false;this.penDismissed=JSON.stringify(this.selection);this.renderPen();}
      else if (event.key === 'Escape' && this.picker) { this.closePicker(); $('#draft-input')?.focus({preventScroll:true}); }
    }, true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.historyInteraction.cancel(); this.cancelRecording(); this.pauseAudio(); this.clearEffects(); } });
    window.addEventListener('pagehide', () => this.leave());
    const resize = () => {
      const viewport = visualViewport;
      if (viewport && innerWidth < 736) {
        const height = Math.max(180, viewport.height);
        document.documentElement.style.setProperty('--chat-viewport', `${height}px`);
        document.body.classList.toggle('chat-keyboard', innerHeight - height > 100);
      } else {
        document.documentElement.style.removeProperty('--chat-viewport');
        document.body.classList.remove('chat-keyboard');
      }
      $('#live-surface')?.classList.toggle('is-editing', !!this.picker || document.activeElement?.id === 'draft-input' || document.body.classList.contains('chat-keyboard'));
      this.reveal.layout();
    };
    visualViewport?.addEventListener('resize', resize); resize();
  }
  applyWritingStyle(){const surface=$('#live-surface');if(!surface)return;const peer=this.peerStyle||this.state.peerDrafts.get(this.state.active?.id)?.writingStyle||this.latestFor(this.state.active?.peer?.id)?.writingStyle||this.state.active?.peer?.writingStyle;this.writing.apply(surface,this.prefs,peer);all('[data-chat="writing-choice"]').forEach(button=>button.setAttribute('aria-pressed',String((this.prefs[button.dataset.key]||({writerFont:'hand',writerInk:'purple',readerFont:'original'}[button.dataset.key]))===button.dataset.value)));}
  writingSettingsHTML(){const row=(key,values)=>`<div class="writing-choice-row">${values.map(([value,label])=>this.button('writing-choice',label,label,`data-key="${key}" data-value="${value}" aria-pressed="${(this.prefs[key]||({writerFont:'hand',writerInk:'purple',readerFont:'original'}[key]))===value}"`)).join('')}</div>`;return `<div class="writing-settings"><section><h3>我的字迹</h3>${row('writerFont',[['hand','温柔手写'],['clear','清晰黑体'],['book','书页宋体']])}</section><section><h3>我的墨色</h3>${row('writerInk',[['purple','墨紫'],['blue','雾蓝'],['gray','暖灰']])}</section><section><h3>我这边的阅读字体</h3>${row('readerFont',[['original','各自字迹'],['clear','统一黑体'],['hand','统一手写'],['book','统一宋体']])}</section>${this.button('sticker-haptics','表情轻触感',this.prefs.stickerHaptics===false?'表情轻触感：已关闭':'表情轻触感：已开启','class="secondary full"')}<small>字体已内置，可离线使用。霞鹜文楷 / Noto Serif SC · SIL OFL 1.1</small></div>`;}
  h(value) { return this.escape(value ?? ''); }
  button(action, label, body = label, attrs = '') { return `<button type="button" data-chat="${action}" aria-label="${this.h(label)}" ${attrs}>${body}</button>`; }
  path(suffix = '') { return `/conversations/${encodeURIComponent(this.state.active.id)}${suffix}`; }
  current() { const token = this.state.token, id = this.state.active?.id, generation = this.generation; return () => token === this.state.token && id === this.state.active?.id && generation === this.generation; }
  async activate() {
    const token = this.state.token, id = this.state.active?.id;
    if (!id || this.state.active.admission === 'pending') return;
    if (this.conversation !== id || this.account !== token) { this.leave(); this.conversation = id; this.account = token; this.recent = []; this.expressions = []; this.codewords = []; }
    const current = this.current(), preferenceVersion = this.preferenceVersion || 0, refreshSerial=this.refreshSerial;
    try {
      const [prefs, history] = await Promise.all([
        this.api('/chat/preferences'), this.api(this.path('/messages?limit=20'))
      ]);
      if (!current()) return;
      if (preferenceVersion === (this.preferenceVersion || 0)) this.prefs = prefs;
      this.recent=[...new Map([...history.messages,...this.recent,...(this.state.latest.get(id)?.values()||[])].map(m=>[m.id,m])).values()].sort((a,b)=>a.sequence-b.sequence).slice(-20);
      this.updateLayout(); this.update(); this.renderPicker();
    } catch (error) { if (current()) this.toast(error.message); }
  }
  headerHTML(history = false) {
    const c=this.state.active;
    if(c.admission==='pending')return '<header class="topbar live-topbar chat-topbar chat-centered"><button class="icon-btn" data-action="confirm-end" aria-label="取消加入">'+this.icon('back')+'</button><div class="chat-identity"><h1>等待房主确认</h1></div><span class="chat-header-spacer"></span></header>';
    const room = c.type === 'room';
    const invite = !history && c.type === 'friend' && c.status === 'active';
    const avatar = this.avatar(c.peer);
    return `<header class="topbar live-topbar chat-topbar chat-centered${invite ? ' has-invite' : ''}">
      ${room ? `<button type="button" class="icon-btn" data-action="confirm-end" aria-label="退出房间">${this.icon('logout')}</button>` : ''}
      ${invite ? `<button type="button" class="icon-btn chat-interaction-settings" data-action="same-page-inbox" aria-label="互动设置" aria-haspopup="dialog" title="互动设置">${this.icon('sliders')}</button>` : ''}
      <div class="chat-identity">${history ? avatar : `<span class="chat-presence-avatar" aria-hidden="true">${avatar}<span class="chat-arrival-ring"></span><span class="chat-presence-pair"></span></span>`}<div class="heading">
        <h1>${this.h(c.peer?.nickname || c.title || '双人房间')}</h1>
        ${history ? `<p class="chat-history-label">${room ? '本次内容 · 退出后清除' : '聊天记录'}</p>` : '<div id="presence" class="chat-presence"><i class="presence-light"></i><span id="presence-label"></span></div>'}
      </div></div>
      <div class="chat-header-actions">
        ${invite ? `<button type="button" class="icon-btn" data-same-page="invite" aria-label="邀请来同页坐一会儿" title="同页邀请">${this.icon('userplus')}</button>` : ''}
        ${history ? this.button('search','搜索聊天记录',this.icon('search'),'class="icon-btn chat-history-search"') : `<button type="button" class="icon-btn" data-action="show-history" aria-label="${room ? '本次内容' : '聊天记录'}" title="${room ? '本次内容' : '聊天记录'}">${this.icon('history')}</button>`}
      </div>
    </header>`;
  }
  blockEntry() {
    const peer = this.state.active?.peer;
    return peer ? `<button type="button" class="secondary full" data-action="block-user" data-user-id="${this.h(peer.id)}" data-user-name="${this.h(peer.nickname)}">拉黑设置</button>` : '';
  }
  liveHTML() {
    const c = this.state.active, d = this.getDraft();
    if(c.admission==='pending') return this.headerHTML()+'<section class="room-waiting"><span class="room-waiting-mark">'+this.icon('shield')+'</span><h2>等待房主确认</h2><p>通过确认后，才会展示本次内容。<br>申请在60秒后到期。</p><button class="secondary" data-action="confirm-end">取消加入</button></section>';

    if (c.status === 'ended') return this.headerHTML() + '<div class="ended-card"><h2>房间已结束</h2><p>说过的话仍然为你们保留。</p><button class="primary" data-action="show-history">查看聊天历史</button></div>';
    return this.headerHTML() + `<section class="live-content chat-live layout-paper" id="live-surface" aria-label="双人实时聊天">
      ${this.challenge?.alertHTML(this.icon('chat')) || ''}
      ${c.type==='room'?'<button type="button" class="room-privacy-note" data-action="room-menu" aria-label="房间与隐私">本次交流临时保留，退出后清除。</button><div id="room-admissions"></div>':''}
      ${!c.peer ? `<div class="room-banner"><span>邀请另一位加入</span><button data-action="invite-code" aria-label="查看邀请码">${this.h(c.inviteCode)} ${this.icon('copy')}</button></div>` : ''}
      <div class="chat-context" id="chat-context" aria-label="最近正式消息"></div>
      <section class="writing-panel peer-panel" id="peer-panel" aria-label="对方的文字区域">
        ${this.challenge?.joinReminderHTML(this.icon('gamepad')) || ''}
        <div class="chat-peer-scroll" id="chat-peer-scroll"><div class="live-text" id="peer-text"></div></div>
        ${this.button('new-peer','查看新内容','有新内容','id="chat-new-peer" hidden')}
      </section>
      ${this.challenge?.peerHTML() || ''}<div class="writing-seam" aria-hidden="true">
        <span class="writing-seam-rail"><span class="writing-seam-sweep"></span></span>
        <span class="writing-seam-center"><i></i><span class="paper-seam-quote">“</span><i></i></span>
        <span class="writing-seam-rail"><span class="writing-seam-sweep"></span></span>
      </div>${this.challenge?.chatHTML() || ''}
      <section class="writing-panel self-panel" id="self-panel" aria-label="我的文字区域">
        <span id="self-status" class="chat-screen-reader-status" role="status"></span>
        ${c.type==='room'?'<button type="button" class="room-sharing-toggle" data-action="toggle-room-sharing" aria-pressed="false">自己先写</button>':''}
        <div id="chat-outgoing" class="chat-outgoing" aria-label="待发消息" hidden></div>
        ${d.reference ? `<div class="message-reference draft-reference"><span>↪ 引用开场问题</span><button data-action="clear-reference" aria-label="移除引用">×</button></div>` : ''}
        <div id="chat-attachment-preview"></div><div class="draft-editor"><div id="draft-mirror" class="draft-input" aria-hidden="true"></div><textarea id="draft-input" class="draft-input" aria-label="实时输入" placeholder="写点什么…" maxlength="4000" rows="3" spellcheck="false">${this.h(d.text)}</textarea></div>
      </section>
      ${this.challenge?.ownHTML() || ''}<div id="writing-pen-tools" class="writing-pen-tools" role="toolbar" aria-label="文字画笔" aria-orientation="vertical" hidden></div><div id="chat-placement-status" aria-live="polite"></div><p id="send-error" class="inline-error" role="alert"></p>
      <div class="draft-footer chat-toolbar">
        ${this.button('emoji','插入表情',this.icon('smile'),'class="icon-btn" aria-expanded="false" aria-controls="emoji-tray"')}
        ${this.button('pen','文字画笔','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M14 3l7 7-8 9-9 1 1-9zM14 3l-3 9m10-2l-9 3m-8 7l7-7"/><circle cx="12" cy="12" r="1.5"/></svg>','class="icon-btn" aria-expanded="false" aria-controls="writing-pen-tools"')}
        <button type="button" class="icon-btn" data-challenge-action="open" aria-label="一起扩写" title="一起扩写" disabled>${this.icon('gamepad')}</button>
        ${this.button('more','更多聊天功能',this.icon('plus'),'class="icon-btn" aria-expanded="false" aria-controls="emoji-tray"')}
        <button class="primary send-btn" id="send-button" data-action="send" aria-label="发送">发送 ${this.icon('send')}</button>${this.button('next','写下一句','写下一句','id="chat-next" class="primary send-btn" hidden')}
      </div><div class="emoji-tray chat-picker" id="emoji-tray" hidden></div><input id="chat-image-file" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden><input id="chat-camera-file" type="file" accept="image/*" capture="environment" hidden></section>`;
  }
  mount() {
    this.route(); this.updateLayout(); this.update(); this.hydrate();
    const chatLog = $('#challenge-chat-messages');
    this.editorObserver?.disconnect();
    this.editorObserver = new ResizeObserver(entries => {
      if (chatLog?.clientHeight && entries.some(entry => entry.target === chatLog)) chatLog.scrollTop = chatLog.scrollHeight;
      this.renderOwnMarks();
      this.layoutPen();
      const draft = this.state.peerDrafts.get(this.state.active?.id);
      const peer = $('#peer-text');
      if (draft && peer) this.writing.render(peer,draft.text,true,Date.now()-(draft.receivedAt||0)<1400,draft.textMarks,draft.selection);
    });
    for (const element of [$('#draft-input'), $('#peer-text'), $('#live-surface'), chatLog]) {
      if (element) this.editorObserver.observe(element);
    }
    document.fonts.ready.then(()=>{if($('#draft-input'))this.renderOwnMarks();});
    const scroll = $('#chat-peer-scroll');
    scroll?.addEventListener('scroll', () => {
      if(this.peerScrollTarget!==null&&Math.abs(scroll.scrollTop-this.peerScrollTarget)<2){this.peerScrollTarget=null;return;}
      this.peerFollowing=scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<20;
      if(this.peerFollowing)$('#chat-new-peer').hidden=true;
    }, {passive:true});
    $('#chat-camera-file')?.addEventListener('change',event=>this.attachImages([...event.target.files]).catch(e=>this.toast(e.message)).finally(()=>{if(event.target.isConnected)event.target.value='';}));
    $('#chat-image-file')?.addEventListener('change', event => this.attachImages([...event.target.files]).catch(e => this.toast(e.message)).finally(() => { if (event.target.isConnected) event.target.value = ''; }));
    $('#draft-input')?.addEventListener('scroll',()=>this.renderOwnMarks(),{passive:true});
    this.renderPicker();this.renderOwnMarks();
  }
  route() {
    if (this.state.view !== 'live') this.updateSamePagePresence(false);
    if (this.state.view !== 'live') this.challenge?.sync();
    if (this.state.view !== 'live' && this.state.view !== 'history') { this.leave(); return; }
    if (this.conversation && this.conversation !== this.state.active?.id) this.leave();
    if (this.state.view !== 'live') { this.closePicker(); this.cancelRecording(); this.pauseAudio(); this.clearEffects(); }
    if (this.state.active?.status === 'ended') { this.closePicker(); this.cancelRecording(); this.closeModal(); }
    this.pauseDetachedAudio();
  }
  updateLayout() {
    const shell = $('#live-surface'); if (!shell) return;
    for (const layout of ['duo','context','paper']) shell.classList.toggle(`layout-${layout}`, layout === 'paper');
    this.renderContext();this.applyWritingStyle();
  }
  updateSamePagePresence(together) {
    const id = together ? this.state.active.id : null;
    const previous = this.samePageConversation;
    this.samePageConversation = id;
    const avatar = $('.chat-presence-avatar', this.app), seam = $('.writing-seam', this.app);
    avatar?.classList.toggle('same-page-present', together);
    seam?.classList.toggle('same-page-present', together);
    if (!id && previous) {
      this.motion.cancelTree(avatar);
      this.motion.cancelTree(seam);
      this.clearEffects();
    }
    if (!id || previous === id) return;

    // The SSE event and the presence response can report the same arrival.
    // Track that transition independently of the DOM and any live-page rerender.
    const sweeps = seam ? all('.writing-seam-sweep', seam) : [];
    sweeps.forEach((sweep, index) => {
      const direction = index === 0 ? 1 : -1;
      this.motion.animate(sweep, [
        { transform: `translateX(${-100 * direction}%)`, opacity: 0 },
        { opacity: 1, offset: .18 },
        { transform: `translateX(${95 * direction}%)`, opacity: 1, offset: .76 },
        { transform: `translateX(${125 * direction}%)`, opacity: 0 }
      ], { duration: 570 });
    });
    this.motion.animate(seam?.querySelector('.writing-seam-center'), [
      { opacity: .48, filter: 'none', offset: 0 },
      { opacity: .48, filter: 'none', offset: .48 },
      { opacity: 1, filter: 'drop-shadow(0 0 4px var(--same-page-glow))', offset: .66 },
      { opacity: 1, filter: 'none' }
    ], { duration: 780, easing: 'linear' });
    this.motion.animate(avatar?.querySelector('.chat-arrival-ring'), [
      { opacity: 0, boxShadow: '0 0 0 0 transparent', offset: 0 },
      { opacity: 0, boxShadow: '0 0 0 0 transparent', offset: .39 },
      { opacity: 1, boxShadow: '0 0 0 3px var(--same-page-glow-soft)', offset: .67 },
      { opacity: 1, boxShadow: '0 0 0 7px transparent' }
    ], { duration: 780, easing: 'linear' });
    this.motion.animate(avatar?.querySelector('.chat-presence-pair'), [
      { opacity: 0, transform: 'scale(.76)', offset: 0 },
      { opacity: 0, transform: 'scale(.76)', offset: .54 }, { opacity: 1, transform: 'scale(1)' }
    ], { duration: 780, easing: 'linear' });
  }
  update() {
    this.challenge?.sync();
    if (this.state.view !== 'live' || !this.state.active || this.state.active.admission === 'pending') return;
    this.updateRoomAdmissions();
    const s = this.state, c = s.active, d = this.getDraft(), visible = document.visibilityState === 'visible';
    if (!s.connected || c.status !== 'active') this.drag.cancel(false);
    this.renderPlacementStatus();
    const together = s.bothPresent && s.connected && visible && c.status === 'active';
    const presence = $('#presence'), label = $('#presence-label');
    if (label) label.textContent = c.status === 'ended' ? '已结束 · 历史保留' : !s.connected ? '连接中 · 共享已暂停' : !c.peer ? '等待加入' : together ? s.peerSharing === false && !this.challenge?.open && !this.challenge?.peerVisit ? '此刻都在 · 私密起草' : '此刻都在' : c.peerOnline === true ? c.peer?.presence === 'dnd' ? '勿扰' : '在线' : c.peerOnline === false ? '暂未在线' : '对方不在本页';
    presence?.classList.toggle('together', together);
    this.updateSamePagePresence(together && !!c.peer);
    const peer = $('#peer-text'); if (!peer) return;
    const draft = together && s.peerSharing !== false ? s.peerDrafts.get(c.id) : null, last = c.peer ? this.latestFor(c.peer.id) : null;
    const contentKey = draft ? `draft:${draft.clientId}` : `message:${last?.id || ''}:${JSON.stringify(last?.reactions || [])}`;
    const scroller = $('#chat-peer-scroll'), following = this.peerFollowing !== false, previousTop = scroller.scrollTop;
    const before = peer.textContent;
    if(draft)this.writing.render(peer,draft.text || '',true,Date.now()-(draft.receivedAt||0)<1400,draft.textMarks,draft.selection);
    else if (peer.dataset.contentKey !== contentKey) peer.innerHTML = last ? this.contentHTML(last,'',true) : '';
    if(!draft)this.writing.render(peer,last?.text||'',false,false);
    this.applyWritingStyle();
    clearTimeout(this.typingTimer);const ownActive=!d.sent&&!d.private&&!!d.text&&Date.now()-(d.typingAt||0)<1400,peerActive=!!draft?.text&&Date.now()-(draft.receivedAt||0)<1400;$('.writing-seam')?.classList.toggle('is-together',ownActive&&peerActive);const deadlines=[ownActive?1400-(Date.now()-d.typingAt):Infinity,peerActive?1400-(Date.now()-draft.receivedAt):Infinity];const next=Math.min(...deadlines);if(Number.isFinite(next))this.typingTimer=setTimeout(()=>this.update(),Math.max(20,next+20));
    peer.dataset.contentKey = contentKey; peer.classList.toggle('typing', !!draft?.text); peer.classList.toggle('empty', !draft && !last);
    if (draft && (before !== peer.textContent || JSON.stringify(draft.selection)!==this.lastPeerSelection)) {
      if (following) this.followPeer();
      else {scroller.scrollTop=previousTop;this.peerScrollTarget=previousTop;$('#chat-new-peer').hidden=false;}
    }
    this.lastPeerSelection=JSON.stringify(draft?.selection);
    const draftStatus = d.sending ? '发送中' : d.error ? '发送失败' : d.sent ? '已发送' : d.editingId ? '修改未发出的句子' : d.private ? '仅自己可见' : '';
    const selfStatus = $('#self-status');
    if (selfStatus.textContent !== draftStatus) selfStatus.textContent = draftStatus;
    const sharing=$('[data-action="toggle-room-sharing"]');if(sharing){sharing.textContent=d.private?'恢复共享':'自己先写';sharing.setAttribute('aria-pressed',String(!!d.private));}
    const input = $('#draft-input'); if (!s.composing && input.value !== d.text) input.value = d.text; input.readOnly=!!this.drag.active;
    $('#send-button').hidden=false;$('#send-button').disabled=!this.canSend(d)||s.composing;$('#send-button').innerHTML='发送 '+this.icon('send');
    $('#chat-next').hidden = true; this.renderOutgoing();
    $('#send-error').textContent = d.error || '';
    this.renderOwnMarks();this.renderPen();this.renderAttachment(); this.hydrate(); this.reveal.layout();
  }
  followPeer() {
    cancelAnimationFrame(this.peerFollowFrame);
    this.peerFollowFrame=requestAnimationFrame(()=>{
      if(this.peerFollowing===false)return;
      const scroll=$('#chat-peer-scroll'),caret=$('#peer-text .writing-caret');if(!scroll)return;
      if(caret&&!caret.hidden){const point=caret.getBoundingClientRect(),box=scroll.getBoundingClientRect();if(point.bottom>box.bottom-5)scroll.scrollTop+=point.bottom-box.bottom+8;else if(point.top<box.top+5)scroll.scrollTop+=point.top-box.top-8;}
      else scroll.scrollTop=scroll.scrollHeight;
      this.peerScrollTarget=scroll.scrollTop;$('#chat-new-peer').hidden=true;
    });
  }
  renderOutgoing() {
    const node=$('#chat-outgoing');if(!node)return;
    const {item,waiting,editing}=this.sentencePreview();
    const key=JSON.stringify([item?.id,item?.state,item?.label,item?.error,waiting,editing]);
    if(node.dataset.key===key)return;node.dataset.key=key;
    node.hidden = !item;
    node.innerHTML=item?'<div class="outgoing-row">'+this.button('view-sentence','查看上一句完整内容','<span>'+this.h(item.label||item.text)+'</span><small>'+this.h(sentenceStatus(item))+'</small>','class="outgoing-copy"')+
      (['failed','unconfirmed'].includes(item.state)?this.button('retry-sentence','重试上一句','重试','class="outgoing-action"'):'')+
      (item.state==='failed'?this.button('edit-sentence','编辑未发出的句子','编辑','class="outgoing-action"'):'')+
      (editing?this.button('cancel-sentence-edit','取消修改并恢复新草稿','返回草稿','class="outgoing-action"'):'')+'</div><div class="outgoing-detail" role="status">'+this.h(editing?'当前新草稿已暂存':waiting?'另有 '+waiting+' 句等待发送':item.error||'')+'</div>':'';
  }
  canSend(d = this.getDraft()) { return !this.uploading && (!!d.text.trim() || !!d.stickerId || !!d.attachments?.length || !!d.voiceBlob); }
  payload(d) { return {textMarks:normalizeMarks(d.text,d.textMarks), ...(d.stickerId ? {stickerId:d.stickerId} : {}), ...(d.attachments?.length ? {mediaIds:d.attachments.map(m => m.id)} : {}) }; }
  contentHTML(message, textHTML = '', hideSticker = false, paperHistory = false) {
    const h = v => this.h(v);
    return '' +
      (message.stickerId && !hideSticker ? `<button type="button" data-chat="received-sticker" data-sticker="${h(message.stickerId)}" class="chat-sticker-message" aria-label="查看贴纸 ${h(messageLabel({...message,text:''}))}"><img src="${stickerAsset(message.stickerId)}" alt="${h(stickerLabel(message.stickerId))}"></button>` : '') +
      (message.media || []).filter(m => m.kind === 'image').map(m => {const size=historyImageSize(m);return `<button type="button" data-chat="image" data-media="${h(m.id)}" data-message="${h(message.id)}" class="chat-image-message" aria-label="查看聊天图片" ${paperHistory?`style="width:${size.width}px;height:${size.height}px"`:''}><img data-chat-media="${h(m.id)}" ${paperHistory?`width="${size.width}" height="${size.height}"`:''} alt="聊天图片"><span class="chat-media-error" hidden>读取失败，点击重试</span></button>`;}).join('') +
      (message.media || []).filter(m => m.kind === 'voice').map(m => paperHistory?`<div class="history-voice"><button type="button" data-chat="history-voice" data-media="${h(m.id)}" aria-label="播放语音"><span class="voice-state">▷</span><span class="voice-wave" aria-hidden="true">${[7,13,9,17,11,6,14,9,5].map(height=>`<i style="height:${height}px"></i>`).join('')}</span><span>${Math.max(1,Math.ceil(m.durationMs/1000))}″</span></button><audio hidden preload="none" data-chat-audio="${h(m.id)}" aria-label="语音试听"></audio>${this.button('reload-audio','重新读取语音','重试',`data-media="${h(m.id)}" hidden`)}</div>`:`<div class="chat-voice"><audio controls preload="none" data-chat-audio="${h(m.id)}" aria-label="语音 ${Math.ceil(m.durationMs / 1000)} 秒"></audio><span>${Math.ceil(m.durationMs / 1000)}″</span>${this.button('reload-audio','重新读取语音','重试',`data-media="${h(m.id)}" hidden`)}</div>`).join('') +
      (validLocation(message.location)?`<a class="chat-location-card" href="${this.h(locationMapURL(message.location))}" target="_blank" rel="noopener noreferrer" aria-label="在地图中查看位置"><img src="/assets/chat-icons/location.svg" alt=""><strong>${this.h(message.location.label)}</strong><span>${locationCoordinates(message.location)}</span><small>查看位置</small></a>`:'')+
      (message.text ? `<span class="chat-message-text">${textHTML || markedHTML(message.text,message.textMarks,h)}</span>` : '') + this.reactionsHTML(message);
  }
  reactionsHTML(message) {
    return `${(message.stickerInteractions||[]).some(i=>i.action==='return')?'<small class="sticker-receipt">已回送 ♡</small>':(message.stickerInteractions||[]).some(i=>i.action==='catch')?'<small class="sticker-receipt">已接住 ♡</small>':''}`;
  }
  messageActions(message) {
    return '';
  }
  remember(message) {
    this.recent = [...this.recent.filter(m => m.id !== message.id), message].sort((a,b) => a.sequence - b.sequence).slice(-20);
    this.challenge?.receivedChat(message);
    if (message.senderId === this.state.me?.id && !message.placement) {
      const d = this.getDraft(message.conversationId);
      if (d.sent && !d.pendingId) { this.discardPreview(d); d.attachments = []; d.stickerId = ''; d.reply = null; }
    }
    this.renderContext();
    if (message.stickerId && stickerOf(message.stickerId) && !this.localPlacedEffects.has(message.clientMessageId)) this.effect('',message.stickerId,message.senderId,message.id,message.placement,message.id);
    else if (message.effect && this.state.active?.id === message.conversationId && this.state.view === 'live' && this.state.connected && this.state.bothPresent) this.effect(message.effect,'',message.senderId,message.id);
  }
  renderContext() {
    const node = $('#chat-context'); if (!node) return;
    node.hidden = true;
    if (!node.hidden) {
      const key = this.recent.map(m => `${m.id}:${messageLabel(m)}`).join('|');
      if (node.dataset.key === key) return; node.dataset.key = key;
      node.innerHTML = this.recent.slice(-4).map(m => `<button data-chat="locate" data-id="${this.h(m.id)}"><b>${m.senderId === this.state.me.id ? '我' : this.h(this.state.active.peer?.nickname || '对方')}</b><span>${this.h(messageLabel(m))}</span></button>`).join('') || '<p>正式发送的话会出现在这里</p>';
      node.scrollTop = node.scrollHeight;
    }
  }
  captureSelection(force=false) {
    const input=$('#draft-input');if(!input||this.state.view!=='live'||this.state.composing)return;
    const d=this.getDraft();if(d.sent||d.sending)return;
    const focused=document.activeElement===input;if(!focused&&!force)return;
    if(focused)this.selection=[input.selectionStart,input.selectionEnd];
    const selection=textSelection(d.text,{start:this.selection[0],end:this.selection[1],direction:input.selectionDirection,focused});
    if(JSON.stringify(d.selection)!==JSON.stringify(selection)){d.selection=selection;this.scheduleDraft();}
    this.renderPen();
  }
  renderOwnMarks() {
    const mirror=$('#draft-mirror'),input=$('#draft-input');if(!mirror||!input)return;
    const d=this.getDraft(),text=this.state.composing?input.value:d.text;
    const marks=this.state.composing?rebaseMarks(d.text,text,d.textMarks):d.textMarks;const key=JSON.stringify([text,marks]);if(mirror.dataset.key!==key){mirror.innerHTML=markedHTML(text,marks,value=>this.h(value))+'<br>';mirror.dataset.key=key;}
    mirror.style.width=input.clientWidth+'px';mirror.style.transform='translate('+(-input.scrollLeft)+'px,'+(-input.scrollTop)+'px)';
  }
  renderPen() {
    const tray=$('#writing-pen-tools');if(!tray)return;const d=this.getDraft(),selected=this.selection[1]>this.selection[0],open=!d.sent&&!d.sending&&!this.state.composing&&(this.penOpen||selected&&document.activeElement?.id==='draft-input'&&this.penDismissed!==JSON.stringify(this.selection));
    tray.hidden=!open;$('#live-surface')?.classList.toggle('has-pen-tools',open);$('[data-chat=pen]')?.setAttribute('aria-expanded',String(open));this.layoutPen();if(!open)return;
    const key=JSON.stringify([selected,d.markUndo?.length,d.textMarks,this.selection]);if(tray.dataset.key===key)return;tray.dataset.key=key;
    const mark=(kind,label,body=label,color='')=>this.button('mark',label,body,`data-kind="${kind}" data-color="${color}" aria-pressed="${selected&&(d.textMarks||[]).some(mark=>mark.kind===kind&&mark.start<=this.selection[0]&&mark.end>=this.selection[1]&&(kind!=='highlight'||mark.color===color))}" ${selected?'':'disabled'}`);
    tray.innerHTML='<div class="pen-heading">'+this.button('pen-close','收起画笔','×')+'</div><div class="pen-actions">'+[['yellow','淡黄'],['purple','浅紫'],['green','浅绿']].map(([color,label])=>mark('highlight',label+'荧光笔','<i class="pen-swatch '+color+'">◐</i>',color)).join('')+'<hr>'+mark('underline','手绘下划线','<span class="pen-underline">划线</span>')+mark('circle','圈住文字','<span class="pen-circle">圈词</span>')+mark('strike','主动划掉','<s>划掉</s>')+'<hr>'+this.button('mark-undo','撤销画笔','↶',d.markUndo?.length?'':'disabled')+mark('clear','清除选中文字的标记','清除')+this.button('writing-settings','字迹与阅读','Aa')+'</div>';
  }
  layoutPen(){const surface=$('#live-surface'),tray=$('#writing-pen-tools');if(!surface||!tray||tray.hidden)return;tray.style.setProperty('--pen-item-size',Math.max(28,Math.min(36,Math.floor((surface.clientHeight-126)/10)))+'px');}
  applyMark(kind,color) {
    const d=this.getDraft(),input=$('#draft-input');if(!input||d.sending||d.sent||this.state.composing||this.selection[0]===this.selection[1])return;
    if((d.textMarks?.length||0)>=MAX_MARKS&&kind!=='clear'){this.toast('记号较多，请先清除一些');return;}
    d.markUndo=(d.markUndo||[]).slice(-19);d.markUndo.push({text:d.text,marks:structuredClone(d.textMarks||[])});
    d.textMarks=toggleMark(d.text,d.textMarks,...this.selection,kind,color||'yellow');
    if(kind==='strike'&&d.textMarks.some(mark=>mark.kind==='strike'&&mark.start<=this.selection[0]&&mark.end>=this.selection[1]))this.selection=[this.selection[1],this.selection[1]];
    d.selection=textSelection(d.text,{start:this.selection[0],end:this.selection[1],focused:true});d.pendingId=null;d.error='';this.renderOwnMarks();this.renderPen();this.syncDraft();
    input.focus({preventScroll:true});input.setSelectionRange(...this.selection);this.captureSelection();
  }
  undoMark(){const d=this.getDraft();if(d.sending||d.sent||this.state.composing)return;const undo=d.markUndo?.pop();if(!undo)return;if(undo.text===d.text)d.textMarks=undo.marks;else{this.toast('文字已修改，请选字清除对应记号');return;}d.pendingId=null;this.renderOwnMarks();this.renderPen();this.syncDraft();}

  togglePicker(tab = 'stickers') {
    if (this.getDraft().sending || this.state.composing) return;
    this.captureSelection(); $('#draft-input')?.blur();
    this.picker = this.picker === tab ? '' : tab; this.renderPicker();
    $('#live-surface')?.classList.toggle('is-editing', !!this.picker);
  }
  closePicker() {
    this.picker = '';
    const tray = $('#emoji-tray');
    if (tray) { this.motion.cancelTree(tray); tray.hidden = true; tray.innerHTML = ''; }
    $('[data-chat=emoji]')?.setAttribute('aria-expanded','false');$('[data-chat=more]')?.setAttribute('aria-expanded','false');
    $('#live-surface')?.classList.toggle('is-editing', document.activeElement?.id === 'draft-input' || document.body.classList.contains('chat-keyboard'));
  }
  renderPicker() {
    const tray = $('#emoji-tray'); if (!tray) return;
    const opening=tray.hidden&&!!this.picker;
    tray.hidden = !this.picker; $('[data-chat=emoji]')?.setAttribute('aria-expanded',String(!!this.picker&&this.picker!=='tools'));$('[data-chat=more]')?.setAttribute('aria-expanded',String(this.picker==='tools')); if (!this.picker) return;
    tray.classList.toggle('chat-tool-drawer',this.picker==='tools');
    if(this.picker==='tools') {
      tray.innerHTML=`<div class="chat-tool-title"><span>聊天工具</span>${this.button('close-picker','收起聊天工具','收起')}</div><div class="chat-tool-grid">${[['choose-image','图片','photo'],['camera','拍摄','camera'],['location','位置','location'],['record','语音','voice']].map(([action,label,icon])=>this.button(action,label,`<span class="chat-tool-icon"><img src="/assets/chat-icons/${icon}.svg" alt=""></span><span>${label}</span>`)).join('')}</div>`;
      return;
    }
    const pack = STICKER_PACKS.find(item => item.id === this.prefs.stickerPack) || STICKER_PACKS[0];
    const focusedPack = document.activeElement?.dataset.category;
    const tabs = STICKER_PACKS.map(({id,label}) => this.button('category',label,label,`data-category="${id}" aria-pressed="${id === pack.id}"`)).join('');
    const stickers = STICKERS.filter(item => item.pack === pack.id).map(item => this.button(
      'sticker-preview', `预览贴纸 ${item.label} · ${pack.label}`,
      this.stickerImage(item.id) + `<span>${this.h(item.label)}${this.prefs.favoriteStickers.includes(item.id) ? ' ★' : ''}</span>`,
      `data-sticker="${item.id}"`
    )).join('');
    tray.innerHTML = `<div class="chat-picker-tabs" role="group" aria-label="表情画风">${tabs}${this.button('close-picker','收起表情','收起')}</div><div id="chat-picker-results"><div class="chat-sticker-grid">${stickers}</div></div><div class="chat-picker-bottom"><small>点按预览 · 长按拖到对方区域，松手发送</small></div>`;
    if (focusedPack) all('[data-chat=category]',tray).find(button => button.dataset.category === focusedPack)?.focus({preventScroll:true});
    if(opening)this.motion.animate(tray,[{opacity:.65,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:190});
  }
  stickerImage(id, className = '') { return stickerOf(id) ? `<img class="${className}" src="${stickerThumbnail(id)}" draggable="false" alt="">` : this.h(id); }
  insert(value) {
    const input = $('#draft-input'), d = this.getDraft(); if (!input || d.sending || this.state.composing) return;
    if (d.sent) { this.nextSentence(false); this.selection = [0,0]; }
    const [start,end] = this.selection.map(n => Math.min(n, input.value.length));
    const text = input.value.slice(0,start) + value + input.value.slice(end);
    if (text.length > 4000) { this.toast('消息最多 4000 字'); return; }
    input.value = text; this.editDraft(text); this.selection = [start + value.length,start + value.length]; input.setSelectionRange(...this.selection);
    if (!this.picker) input.focus({preventScroll:true});
  }
  nextSentence(focus = true) {
    const d = this.getDraft(); if (d.sending) return;
    this.discardPreview(d); Object.assign(d, {text:'',textMarks:[],markUndo:[],selection:textSelection('',{start:0,end:0,focused:focus}),sent:false,error:'',pendingId:null,reference:null,reply:null,stickerId:'',attachments:[]});
    $('.draft-reference')?.remove(); this.editDraft(''); this.update(); this.selection = [0,0]; if (focus) $('#draft-input')?.focus({preventScroll:true});
  }
  async savePrefs(patch) {
    this.preferenceVersion = (this.preferenceVersion || 0) + 1;
    const version=this.preferenceVersion,old = this.prefs,current = this.current(); this.prefs = {...this.prefs,...patch}; this.renderPicker(); this.updateLayout();
    this.preferenceQueue = (this.preferenceQueue || Promise.resolve()).catch(()=>{}).then(async () => {
      if (!current()) return;
      try { const result = await this.api('/chat/preferences',{method:'PATCH',body:patch}); if (current()&&version===this.preferenceVersion) this.prefs = {...this.prefs,...result}; }
      catch (e) { if (current()&&version===this.preferenceVersion) { this.prefs = old; this.renderPicker(); this.updateLayout(); this.toast(e.message); } }
    });
    await this.preferenceQueue;
  }
  findMessage(id) { return this.recent.find(m => m.id === id) || this.state.messages.get(this.state.active.id)?.find(m => m.id === id) || [...(this.state.latest.get(this.state.active.id)?.values() || [])].find(m => m.id === id); }
  historyMenu(id){
    const message=this.findMessage(id);if(!message||this.state.view!=='history')return;
    this.openModal('这条记录',`<div class="history-message-menu">${message.text&&this.state.active?.type!=='room'?this.button('copy-history-text','复制文字','复制文字',`class="secondary full" data-id="${this.h(id)}"`):''}${this.state.active?.status==='active'?this.messageActions(message):''}${this.state.active?.type!=='room'&&message.stickerId&&stickerOf(message.stickerId)?this.button('received-sticker','查看与收藏贴纸','查看与收藏贴纸',`class="secondary full" data-sticker="${this.h(message.stickerId)}"`):''}<small>操作不会更改消息内容</small></div>`);
  }
  chooseHistoryDay(day=''){
    this.openModal('按日期查找',`<label class="history-date-label">选择聊天日期<input id="history-date" type="date" min="1970-01-01" max="${historyDay(new Date().toISOString())}" value="${/^\d{4}-\d{2}-\d{2}$/.test(day)?day:historyDay(new Date().toISOString())}"></label>${this.button('confirm-history-date','查找当天的聊天','查找记录','class="primary full"')}<p id="history-date-error" class="inline-error" role="status"></p>`);
  }
  async action(button) {
    const action = button.dataset.chat, d = this.getDraft(), current = this.current(),owner=this.modal;
    if (action === 'close-chat-modal') return this.closeModal();
    if (action === 'retry-sentence') return this.retrySentence();
    if (action === 'edit-sentence') return this.editFailedSentence();
    if (action === 'cancel-sentence-edit') return this.cancelSentenceEdit();
    if (action === 'view-sentence') {const item=this.sentencePreview().item;if(item)this.openModal('上一句 · '+sentenceStatus(item),'<div class="sentence-full-text">'+this.h(item.text||item.label)+'</div>');return;}
    if(action==='history-date')return this.chooseHistoryDay(button.dataset.day||'');
    if(action==='confirm-history-date'){
      const day=$('#history-date')?.value;if(!day)return;button.disabled=true;
      try{await this.locateDay(day);if(current()&&owner===this.modal)this.closeModal();}catch(error){if(current()&&owner===this.modal)$('#history-date-error').textContent=error.message;}finally{if(button.isConnected)button.disabled=false;}return;
    }
    if(this.state.active?.type==='room'&&['copy-history-text','favorite-sticker'].includes(action))return;
    if(action==='copy-history-text'){const message=this.findMessage(button.dataset.id);if(message?.text){try{await navigator.clipboard.writeText(message.text);this.toast('文字已复制');this.closeModal();}catch{this.toast('暂时无法复制，请重试');}}return;}
    if(action==='history-voice'){
      const audio=all('[data-chat-audio]').find(node=>node.dataset.chatAudio===button.dataset.media);if(!audio)return;
      if(!audio.paused){audio.pause();return;}if(audio.dataset.loaded!=='yes'){const url=await this.cache.get(button.dataset.media);if(!current()||!audio.isConnected)return;audio.src=url;audio.dataset.loaded='yes';}await audio.play();return;
    }
    if(action==='writing-settings'){this.penOpen=false;this.penDismissed=JSON.stringify(this.selection);this.renderPen();return this.openModal('字迹与阅读',this.writingSettingsHTML());}
    if(action==='writing-choice'){const key=button.dataset.key;if(!['writerFont','writerInk','readerFont'].includes(key))return;await this.savePrefs({[key]:button.dataset.value});return;}
    if(action==='pen'){if(d.sent||d.sending||this.state.composing)return;this.captureSelection();this.penOpen=$('#writing-pen-tools')?.hidden!==false;this.penDismissed=this.penOpen?'':JSON.stringify(this.selection);this.renderPen();return;}
    if(action==='pen-close'){this.penOpen=false;this.penDismissed=JSON.stringify(this.selection);this.renderPen();return;}
    if(action==='mark')return this.applyMark(button.dataset.kind,button.dataset.color);
    if(action==='mark-undo')return this.undoMark();
    if (action === 'emoji') return this.togglePicker();
    if (action === 'retry-placed') {const attempt=[...this.placedSends.values()].find(a=>a.conversationId===this.state.active?.id&&a.error);if(attempt)await this.submitPlacedSticker(attempt.conversationId,attempt);return;}
    if (action === 'cancel-placed') {for(const [key,a]of this.placedSends)if(a.conversationId===this.state.active?.id&&!a.busy)this.placedSends.delete(key);this.renderPlacementStatus();return;}
    if (action === 'close-picker') return this.closePicker();
    if (action === 'category') {
      const pack = button.dataset.category;
      if (pack !== this.prefs.stickerPack && STICKER_PACKS.some(item => item.id === pack)) await this.savePrefs({stickerPack:pack});
      return;
    }
    if (action === 'next') return this.nextSentence();
    if (action === 'new-peer') { this.peerFollowing=true;this.followPeer();button.hidden=true;return; }
    if(action==='more'){this.closeModal();$('#draft-input')?.blur();this.picker=this.picker==='tools'?'':'tools';this.renderPicker();return;}
    if (action === 'layout') { await this.savePrefs({layout:button.dataset.layout}); if (current()) this.closeModal(); return; }
    if (action === 'open-stickers' || action === 'open-shared') { this.closeModal(); this.picker = action === 'open-stickers' ? 'stickers' : 'shared'; $('#draft-input')?.blur(); this.renderPicker(); return; }
    if (action === 'sticker-preview' || action === 'received-sticker') return this.previewSticker(button.dataset.sticker);
    if (action === 'favorite-sticker') { await this.savePrefs({favoriteStickers:this.toggleItem(this.prefs.favoriteStickers,button.dataset.sticker)}); if (current()&&owner===this.modal) this.previewSticker(button.dataset.sticker); return; }
    if(action==='sticker-haptics'){await this.savePrefs({stickerHaptics:this.prefs.stickerHaptics===false});if(current()&&owner===this.modal)this.openModal('字迹与阅读',this.writingSettingsHTML());return;}
    if(action==='direct-sticker'){const id=button.dataset.sticker;this.closeModal(false);this.closePicker();const root=$('#peer-panel'),stage=stickerStage(root);await this.placeSticker(id,{...safeStickerPoint(root,stage.x+stage.width*.6,stage.y+stage.height*.65),target:'recipient'});return;}
    if (action === 'attach-sticker') {
      if (d.sending) return;
      if(this.uploading){this.toast('图片正在准备，请等待完成或离开当前聊天取消');return;}
      if (d.sent) this.nextSentence(false);
      this.discardPreview(d); d.attachments=[]; d.stickerId=button.dataset.sticker; this.rememberSticker(d.stickerId); d.pendingId=null; d.sent=false; d.error=''; this.closeModal(); this.closePicker(); this.update(); this.toast('贴纸已放入编辑区，可添加文字后发送'); return;
    }
    if (action === 'clear-attachment') { if (d.sending) return; this.discardPreview(d); d.attachments=[];d.stickerId=''; d.pendingId=null;this.update(); return; }
    if (action === 'locate') { this.closeModal(); this.closePicker(); return this.locate(button.dataset.id,button.dataset.query||''); }

    if (action === 'search') return this.searchModal();





    if(action==='camera'){this.closePicker();$('#chat-camera-file')?.click();return;}
    if(action==='location')return this.chooseLocation();
    if(action==='send-location')return this.sendLocation(button);
    if (action === 'choose-image') { this.closeModal();this.closePicker(); $('#chat-image-file')?.click();return; }
    if (action === 'image') { const m=this.findMessage(button.dataset.message); this.viewer.open((m?.media||[]).filter(m=>m.kind==='image').map(m=>m.id),button.dataset.media,button); return; }
    if (action === 'reload-audio') { button.hidden=true;const audio=button.parentNode.querySelector('audio');this.cache.forget(button.dataset.media);audio.removeAttribute('data-loaded');this.hydrate();return; }
    if (action === 'record') { this.closeModal();this.closePicker();return this.startRecording(); }
    if (action === 'stop-recording') return this.stopRecording();
    if (action === 'cancel-recording') { this.cancelRecording();this.closeModal();return; }
  }
  toggleItem(items, value) { return items.includes(value) ? items.filter(i=>i!==value) : [...items,value].slice(-64); }
  rememberSticker(id) { if (this.state.active?.type !== 'room' && stickerOf(id)) this.savePrefs({recentStickers:[id,...(this.prefs.recentStickers || []).filter(value => value !== id)].slice(0,48)}); }
  previewSticker(id) {
    const s=stickerOf(id); if(!s)return;
    this.openModal(s.label,`<img class="chat-sticker-preview" draggable="false" data-drag-sticker="${id}" src="${stickerAsset(id)}" alt="${this.h(s.label)}"><div class="form-actions">${this.state.active?.type!=='room'?this.button('favorite-sticker','收藏贴纸',this.prefs.favoriteStickers.includes(id)?'★ 已收藏':'☆ 收藏',`class="secondary" data-sticker="${id}"`):''}</div>${this.state.active?.status==='active'?this.button('direct-sticker','直接送给对方','直接送出',`class="primary full" data-sticker="${id}"`)+this.button('attach-sticker','添加说明后发送','添加说明后发送',`class="primary full" data-sticker="${id}"`):''}`);
  }
  searchModal() { this.openModal('搜索当前聊天', '<label class="chat-search-local"><input class="field" id="chat-search-local" aria-label="搜索当前聊天记录" placeholder="搜索正式发送的文字、贴纸…" maxlength="100"></label><div id="chat-search-results" aria-live="polite"><p class="small-note">输入关键词，只搜索当前聊天的正式消息。</p></div>'); $('#chat-search-local')?.focus({preventScroll:true}); }
  input(event) {
    const input=event.target;if(event.isComposing)return;
    if(input.id==='chat-search-local'){
      clearTimeout(this.searchTimer);const query=input.value.trim(), current=this.current(), serial=this.searchSerial=(this.searchSerial||0)+1;
      this.searchTimer=setTimeout(async()=>{
        const box=$('#chat-search-results');if(!box)return;if(!query){box.innerHTML='<p class="small-note">输入关键词，搜索当前聊天。</p>';return;}
        box.textContent='正在搜索…';
        try{const result=await this.api(this.path(`/search?q=${encodeURIComponent(query)}`));if(!current()||serial!==this.searchSerial||!box.isConnected)return;box.innerHTML=result.messages.map(m=>this.button('locate',`查看消息 ${messageLabel(m)}`,`<span>${this.h(messageLabel(m))}</span><small>${new Date(m.createdAt).toLocaleString('zh-CN')}</small>`,`class="chat-search-hit" data-id="${this.h(m.id)}" data-query="${this.h(query)}"`)).join('')||'<p class="small-note">没有匹配的正式消息</p>';}catch(e){if(current()&&box.isConnected&&serial===this.searchSerial)box.textContent=e.message;}
      },250);
    }
  }
  openModal(title,body) {
    this.closeModal(false);this.returnFocus=document.activeElement;
    const root=document.createElement('div');root.id='chat-modal-root';root.className='chat-modal-root';root.innerHTML=`<section class="chat-modal" role="dialog" aria-modal="true" aria-label="${this.h(title)}"><header><h2>${this.h(title)}</h2>${this.button('close-chat-modal','关闭聊天面板','×')}</header><div class="chat-modal-body">${body}</div></section>`;
    this.modal=root;this.modalInert=[this.app,$('#modal-root'),$('#social-modal-root')].filter(Boolean).map(n=>[n,n.inert]);this.modalInert.forEach(([n])=>n.inert=true);this.app.closest('.device').append(root);this.motion.overlay(root);$('button',root)?.focus({preventScroll:true});
    root.addEventListener('click',e=>{if(e.target===root)this.closeModal();});
  }
  closeModal(focus=true) {
    if(!this.modal)return;clearTimeout(this.searchTimer);this.searchSerial=(this.searchSerial||0)+1;
    this.motion.cancelTree(this.modal);this.modal.remove();this.modal=null;this.modalInert?.forEach(([n,inert])=>n.inert=inert);this.modalInert=[];
    if(this.recording||this.recordingPending)this.cancelRecording();
    if(focus&&this.returnFocus?.isConnected)this.returnFocus.focus({preventScroll:true});
  }
  discardMedia(id,token=this.state.token) { return fetch(`/api/chat/media/${encodeURIComponent(id)}/discard`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:'{}'}).catch(()=>{}); }
  async upload(blob,kind,id,current) {
    const token=this.state.token, controller=new AbortController();this.uploadControllers ||= new Set();this.uploadControllers.add(controller);
    const timeout=setTimeout(()=>controller.abort(),30000);
    try{
      const response=await fetch(`/api/conversations/${encodeURIComponent(id)}/media?kind=${kind}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':blob.type},body:blob,signal:controller.signal});
      const result=await response.json();if(!response.ok)throw new Error(result.error?.message||'附件上传失败');if(!current()){if(result.data?.id)this.discardMedia(result.data.id,token);return null;}return result.data;
    }catch(e){if(e.name==='AbortError')throw new Error('附件上传已暂停或超时，请重试。');throw e;}finally{clearTimeout(timeout);this.uploadControllers.delete(controller);}
  }
  async attachImages(files) {
    if(!files.length)return;const current=this.current(), d=this.getDraft(), id=this.state.active.id;
    if(d.sending||this.uploading)return;if(files.length>9)throw new Error('一次最多选择 9 张图片');
    if(files.some(f=>f.size>8*1024*1024))throw new Error('每张图片不能超过 8MB');
    if(d.sent)this.nextSentence(false);this.uploading=true;this.update();this.toast('正在准备图片…');
    const serial=++this.uploadSerial,attachments=[],token=this.state.token;d.preparingAttachments=serial;let committed=false;
    try{for(const file of files){const media=await this.upload(file,'image',id,current);if(!current())return;if(media)attachments.push(media);}if(current()){this.discardPreview(d);d.stickerId='';d.attachments=attachments;d.pendingId=null;d.sent=false;d.error='';committed=true;this.update();this.toast('图片已就绪，可添加文字后发送');}}
    finally{if(d.preparingAttachments===serial)delete d.preparingAttachments;if(!committed)attachments.forEach(m=>this.discardMedia(m.id,token));if(serial===this.uploadSerial){this.uploading=false;if(current())this.update();}}
  }
  async startRecording() {
    if(this.getDraft().sending||this.recording||this.recordingPending)return;
    this.openModal('录一段想说的话',`<p id="chat-record-time" role="status">正在请求麦克风…</p><p class="small-note">最长 60 秒，结束后可试听并添加文字。正式发送前只在本机内存中。</p><div class="form-actions">${this.button('cancel-recording','取消录音','取消','class="secondary"')}${this.button('stop-recording','结束录音并试听','结束并试听','class="primary" disabled')}</div>`);
    const current=this.current();this.recordingPending=true;
    try{const ready=await this.recorder.start();if(!current()||!ready){this.cancelRecording();return;}this.recordingPending=false;this.recording=true;$('#chat-record-time').textContent='正在录音 0s / 60s';$('[data-chat=stop-recording]').disabled=false;}
    catch(e){this.cancelRecording();if(current()){this.closeModal();this.toast(e.message);}}
  }
  async stopRecording() {
    if(!this.recording)return;this.recording=false;const current=this.current(),d=this.getDraft();
    try{const {blob,durationMs}=await this.recorder.stop();if(!current())return;this.closeModal();if(d.sent)this.nextSentence(false);this.discardPreview(d);d.stickerId='';d.attachments=[];d.voiceBlob=blob;d.voiceDuration=durationMs;d.previewUrl=URL.createObjectURL(blob);d.pendingId=null;this.update();}
    catch(e){if(current()){this.closeModal();this.toast(e.message);}}
  }
  cancelRecording() { this.recording=false;this.recordingPending=false;this.recorder.cancel(); }
  async prepareSend(d, conversationId = this.state.active?.id, isCurrent = null) {
    if(!d.voiceBlob || d.attachments?.some(m => m.kind === 'voice'))return;const current=isCurrent||this.current(),id=conversationId;
    const media=await this.upload(d.voiceBlob,'voice',id,current);if(!current())throw new Error('已离开当前聊天，语音没有发送');
    d.attachments=[media]; // Keep local preview until the send is confirmed, including on a failed HTTP retry.
  }
  renderAttachment() {
    const node=$('#chat-attachment-preview');if(!node)return;const d=this.getDraft();
    const sent=d.sent?this.latestFor(this.state.me.id):null;
    const key=`${sent?.id||''}|${d.stickerId||''}|${d.attachments?.map(m=>m.id).join(',')||''}|${d.previewUrl||''}|${this.uploading}|${d.sending}`;if(node.dataset.key===key)return;node.dataset.key=key;
    all('audio',node).forEach(n=>{n.pause();n.removeAttribute('src');n.load();});
    node.innerHTML=sent&&sent.kind!=='text'&&!sent.stickerId?`<div class="chat-sent-rich">${this.contentHTML({...sent,text:''})}</div>`:d.stickerId?`<div class="chat-preview"><img class="chat-draft-sticker" src="${stickerAsset(d.stickerId)}" alt="待发送贴纸">${this.button('clear-attachment','移除待发送贴纸','×',d.sending?'disabled':'')}</div>`:d.previewUrl?`<div class="chat-preview"><audio controls src="${this.h(d.previewUrl)}" aria-label="待发送语音试听"></audio>${this.button('clear-attachment','移除待发送语音','×',d.sending?'disabled':'')}</div>`:d.attachments?.length?`<div class="chat-preview"><div class="chat-preview-images">${d.attachments.map(m=>`<img data-chat-media="${this.h(m.id)}" alt="待发送图片">`).join('')}</div>${this.button('clear-attachment','移除待发送图片','×',d.sending?'disabled':'')}</div>`:this.uploading?'<p class="small-note" role="status">正在准备图片…</p>':'';
  }
  discardPreview(d) {
    if (!d.sent && !d.sending) for (const media of d.attachments || []) if(!this.isQueuedMedia?.(media.id))this.api(`/chat/media/${encodeURIComponent(media.id)}/discard`,{method:'POST',body:{}}).catch(()=>{});
    if(d.previewUrl){all('audio').filter(n=>n.src===d.previewUrl).forEach(n=>{n.pause();n.removeAttribute('src');n.load();});URL.revokeObjectURL(d.previewUrl);}delete d.previewUrl;delete d.voiceBlob;
  }
  hydrate() {
    const token=this.state.token,generation=this.generation;
    const images=all('[data-chat-media]',this.app),audio=all('[data-chat-audio]',this.app);
    this.cache.retain([...audio.map(n=>n.dataset.chatAudio),...(this.viewer.active?[this.viewer.active.ids[this.viewer.active.index]]:[])]);
    this.thumbnails.retain(images.map(n=>n.dataset.chatMedia));
    for(const node of [...images,...audio]){
      if(node.dataset.loaded)continue;node.dataset.loaded='pending';const id=node.dataset.chatMedia||node.dataset.chatAudio;
      const failed=()=>{if(!node.isConnected||token!==this.state.token||generation!==this.generation)return;node.dataset.loaded='error';const error=$('.chat-media-error',node.parentNode)||$('[data-chat=reload-audio]',node.parentNode);if(error)error.hidden=false;};
      const cache = node.tagName === 'IMG' ? this.thumbnails : this.cache;
      node.onerror=()=>{cache.forget(id);failed();};
      if(node.tagName==='AUDIO'){
        const playback=()=>{const button=node.parentNode.querySelector('[data-chat="history-voice"]');if(button){button.setAttribute('aria-label',node.paused?'播放语音':'暂停语音');button.querySelector('.voice-state').textContent=node.paused?'▷':'Ⅱ';}};
        node.onpause=playback;node.onended=playback;node.onplay=()=>{all('audio').filter(a=>a!==node).forEach(a=>a.pause());playback();};
      }
      cache.get(id).then(url=>{if(!url||!node.isConnected||token!==this.state.token||generation!==this.generation)return;node.src=url;node.dataset.loaded='yes';}).catch(failed);
    }
  }
  pauseAudio() { all('audio').forEach(n=>n.pause()); }
  pauseDetachedAudio() { /* Routed audio nodes lose their source synchronously on leave/reset. */ }
  effect(kind, stickerId='', senderId='', eventId='', point=null,sourceId='',isReturn=false) {
    if(document.hidden || this.state.view !== 'live' || !this.state.bothPresent && senderId!==this.state.me?.id || !this.state.connected || this.state.active?.status !== 'active')return;
    const id = stickerId || {moon:'jelly-goodnight',stars:'jelly-happy',hug:'jelly-hug'}[kind];
    if (!stickerOf(id)) return;
    const own = senderId === this.state.me.id, targetOwn=point?.target==='sender'?own:!own,root = $(targetOwn ? '#self-panel' : '#peer-panel'); if (!root) return;
    this.reveal.show({root,stickerId:id,source:own?'你':this.state.active.peer?.nickname || '对方',eventId,point,region:revealRegion(root),fromOwn:own,sourceId,sender:senderId,isReturn});
  }
  hidePickerForDrag() {
    const tray=$('#emoji-tray');this.picker='';
    if(!tray||tray.hidden)return;
    tray.style.height=tray.getBoundingClientRect().height+'px';tray.classList.add('quote-picker-collapsing');tray.setAttribute('aria-hidden','true');
    this.motion.animate(tray,[{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(60px)'}],{duration:160,fill:'both'});
    this.dragPickerTimer=setTimeout(()=>this.finishPickerDrag(),this.motion.sync()?160:0);
  }
  finishPickerDrag() {
    clearTimeout(this.dragPickerTimer);const tray=$('#emoji-tray');
    if(tray){tray.classList.remove('quote-picker-collapsing');tray.style.removeProperty('height');tray.removeAttribute('aria-hidden');}
    this.closePicker();
  }
  haptic(){if(this.prefs.stickerHaptics!==false&&this.motion.sync())try{navigator.vibrate?.(10);}catch{}}
  async interact(action,slot,placement=null){
    if(!slot.sourceId||(action!=='arrive'&&slot.busy)||this.state.view!=='live'||!this.state.bothPresent)return;if(action!=='arrive'){slot.busy=true;this.reveal.hold(slot.sourceId);}const current=this.current(),token=this.state.token,conversationId=this.state.active.id;
    slot.keys||={};const clientKey=slot.keys[action]||=this.uuid();if(action==='return')this.reveal.seen.add(clientKey);
    try{const result=await this.api(`/conversations/${conversationId}/messages/${slot.sourceId}/sticker-interaction`,{method:'POST',timeoutMs:2500,body:{action,clientKey,clientId:this.clientId,placement}});if(!current())return;slot.retryAction='';this.updateMessage(result.message);if(result.event)this.interactionEvent(result.event);else this.reveal.feedback(slot.sourceId,action);}
    catch(e){if(action!=='arrive'&&current()&&!slot.confirmed?.has(action)){slot.retryAction=action;slot.retryPlacement=placement;slot.label&&(slot.label.textContent='未确认，点按重试');this.reveal.retry(slot);this.toast(e.message);}}
    finally{if(action!=='arrive')slot.busy=false;}
  }
  interactionEvent(event){if(event.conversationId!==this.state.active?.id||this.state.view!=='live'||!this.state.bothPresent)return;
    if(event.action==='return'){this.reveal.feedback(event.messageId,'return');this.effect('',event.stickerId,event.userId,event.eventId,event.placement,event.messageId,true);}
    else this.reveal.feedback(event.messageId,event.action);
  }
  async returnSticker(id,point,sourceId){const slot=[...this.reveal.slots.values()].find(s=>s.sourceId===sourceId)||{sourceId,keys:{}};this.haptic();this.effect('',id,this.state.me.id,'local-return:'+sourceId,point,sourceId,true);await this.interact('return',slot,{...point,target:'recipient'});}
  async placeSticker(id,point){
    if(!stickerOf(id)||this.state.active?.status!=='active'||!this.state.connected)return;
    const conversationId=this.state.active.id;if([...this.placedSends.values()].filter(a=>a.conversationId===conversationId).length>=4){this.toast('先重试或取消尚未确认的贴纸');return;}
    const attempt={conversationId,body:{text:'',stickerId:id,placement:point,clientMessageId:this.uuid()},token:this.state.token,busy:false,error:''};
    this.localPlacedEffects.add(attempt.body.clientMessageId);if(this.localPlacedEffects.size>256)this.localPlacedEffects.delete(this.localPlacedEffects.values().next().value);
    this.effect('',id,this.state.me.id,'local:'+attempt.body.clientMessageId,point);
    this.placedSends.set(attempt.body.clientMessageId,attempt);this.rememberSticker(id);await this.submitPlacedSticker(conversationId,attempt);
  }
  async submitPlacedSticker(id,attempt){if(attempt.busy||attempt.token!==this.state.token)return;attempt.busy=true;attempt.error='';this.renderPlacementStatus();
    try{const message=await this.api(`/conversations/${encodeURIComponent(id)}/messages`,{method:'POST',body:attempt.body,timeoutMs:2500});if(attempt.token===this.state.token)this.acceptMessage(message);}
    catch(e){if(attempt.token===this.state.token&&this.placedSends.get(attempt.body.clientMessageId)===attempt)attempt.error=e.message;}
    finally{attempt.busy=false;if(attempt.token===this.state.token)this.renderPlacementStatus();}
  }
  acknowledgePlaced(message){this.reveal.acknowledge(message);if(message.placement&&message.senderId===this.state.me?.id){this.placedSends.delete(message.clientMessageId);this.renderPlacementStatus();}}
  renderPlacementStatus(){const node=$('#chat-placement-status');if(!node)return;const attempts=[...this.placedSends.values()].filter(a=>a.conversationId===this.state.active?.id);node.innerHTML=attempts.some(a=>a.error)?'<span>贴纸未确认，草稿已保留</span>'+this.button('retry-placed','重试发送贴纸','重试贴纸')+this.button('cancel-placed','取消贴纸重试','取消'):'';}
  clearEffects(){this.reveal.clear();}
  async chooseLocation() {
    this.closePicker();this.locationPoint=null;this.locationKey=this.uuid();
    this.openModal('发送位置','<p class="small-note" id="chat-location-status" role="status">正在获取当前位置…</p>');
    const current=this.current(),modal=this.modal;
    if(!navigator.geolocation){$('#chat-location-status').textContent='当前环境无法定位，请使用手机应用或安全连接后重试';return;}
    navigator.geolocation.getCurrentPosition(position=>{
      if(!current()||modal!==this.modal)return;
      const point={latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:Math.min(100000,Math.max(0,position.coords.accuracy||0)),label:'我的位置'};
      if(!validLocation(point)){$('#chat-location-status').textContent='位置信息暂不可用';return;}
      this.locationPoint=point;
      $('.chat-modal-body',modal).innerHTML=`<div class="chat-location-card"><img src="/assets/chat-icons/location.svg" alt=""><strong>我的位置</strong><span>${locationCoordinates(point)}</span></div>${this.button('send-location','确认发送当前位置','发送位置','class="primary full"')}<p class="inline-error" id="chat-location-error" role="status"></p>`;
    },()=>{if(current()&&modal===this.modal)$('#chat-location-status').textContent='暂时无法定位，请确认位置权限与系统定位服务后重试';},{enableHighAccuracy:true,timeout:8000,maximumAge:0});
  }
  async sendLocation(button) {
    if(!validLocation(this.locationPoint)||button.disabled)return;
    const point=this.locationPoint,current=this.current(),modal=this.modal;button.disabled=true;
    try {const message=await this.api(this.path('/messages'),{method:'POST',body:{text:'',location:point,clientMessageId:this.locationKey}});if(current()){this.acceptMessage(message);if(this.modal===modal)this.closeModal();}}
    catch(error){if(current()&&modal===this.modal)$('#chat-location-error').textContent=error.message||'位置未确认发送，请重试';}
    finally {if(button.isConnected)button.disabled=false;}
  }
  async refresh() {
    const current=this.current(),serial=++this.refreshSerial;if(!this.state.active)return;
    const detail=await this.api(this.path());if(!current()||serial!==this.refreshSerial)return;
    for(const message of detail.lastMessages)this.updateMessage(message);
    if(this.state.view==='history')await this.refreshHistory();else{this.update();this.renderPicker();}
  }
  updateRoomAdmissions() {
    const node=$('#room-admissions'), c=this.state.active;if(!node||c?.type!=='room')return;
    const key=JSON.stringify(c.requests||[]);if(node.dataset.key===key)return;node.dataset.key=key;
    node.innerHTML=(c.requests||[]).map(request=>`<div class="room-admission"><span><strong>${this.h(request.nickname)}</strong> 希望加入</span><button class="tiny-btn" data-action="decline-room-request" data-request="${this.h(request.id)}">拒绝</button><button class="tiny-btn accept" data-action="accept-room-request" data-request="${this.h(request.id)}">允许加入</button></div>`).join('');
  }
  forgetRoom(id) {
    for(const [key,attempt]of this.placedSends)if(attempt.conversationId===id||key===id)this.placedSends.delete(key);
    if(this.conversation===id){this.leave();this.recent=[];this.expressions=[];this.codewords=[];this.conversation='';}
  }
  leave() {
    this.updateSamePagePresence(false);
    cancelAnimationFrame(this.peerFollowFrame);this.peerFollowing=true;this.peerScrollTarget=null;this.lastPeerSelection='';
    this.editorObserver?.disconnect();this.penOpen=false;this.penDismissed='';this.selection=[0,0];
    this.historyInteraction.cancel();
    this.locationPoint=null;this.locationKey='';clearTimeout(this.typingTimer);this.writing.reset();this.peerStyle=null;this.wasSent=false;
    this.drag.cancel(false);clearTimeout(this.dragPickerTimer);this.generation++;this.uploadSerial++;this.closeModal(false);this.closePicker();this.cancelRecording();this.pauseAudio();this.viewer.close(false);this.clearEffects();
    for(const c of this.uploadControllers||[])c.abort();this.uploading=false;
    all('[data-chat-audio]').forEach(n=>{n.pause();n.removeAttribute('src');n.load();});this.cache.clear();this.thumbnails.clear();
  }
  reset(){this.leave();this.placedSends.clear();for(const d of this.state.drafts.values())this.discardPreview(d);this.prefs={layout:'duo',favoriteEmoji:[],recentEmoji:[],favoriteStickers:[],recentStickers:[],stickerPack:'jelly'};this.conversation='';this.account='';this.recent=[];this.expressions=[];this.codewords=[];}
}
