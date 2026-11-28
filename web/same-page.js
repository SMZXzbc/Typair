import { PaperStarsUI } from './paper-stars.js';
const defaults = () => ({ inviteAlerts: true, knocksEnabled: true, knockHaptics: true });

export class SamePageUI {
  constructor(bridge) {
    Object.assign(this, bridge);
    this.token = ''; this.preferences = defaults(); this.incoming = []; this.outgoing = [];
    this.root = document.createElement('div'); this.root.className = 'same-page-layer';
    document.querySelector('.device').append(this.root);
    this.root.addEventListener('click', event => {
      const button = event.target.closest('[data-same-page]');
      if (button) { event.preventDefault(); this.act(button).catch(error => this.toast(error.message)); }
    });
    document.addEventListener('click', event => {
      const button = event.target.closest('[data-same-page]');
      if (button && !this.root.contains(button)) { event.preventDefault(); this.act(button).catch(error => this.toast(error.message)); }
    });
    this.stars=new PaperStarsUI({allowed:()=>this.starDisplayAllowed(),canSend:()=>this.starAllowed(),key:()=>this.token+':'+this.navigationKey(),onSend:point=>this.sendStars(point),reduced:()=>matchMedia('(prefers-reduced-motion: reduce)').matches||this.state.me?.animations===false,haptics:()=>this.preferences.knockHaptics});
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && this.sheet) { event.preventDefault(); this.close(); } });
    document.addEventListener('visibilitychange', () => { this.clearPulse(); this.render(); if (!document.hidden) this.refresh(); });
    this.seen = new Set(); this.resolved = new Set(); this.cooldowns = new Map(); this.sendKeys = new Map();
  }
  session(token, snapshot) {
    if (token === this.token) { this.sync(); return; }
    this.reset(); this.token = token;
    if (token && snapshot) this.apply(snapshot); else if (token) this.refresh();
  }
  reset() {
    this.token = ''; this.revision = (this.revision || 0) + 1; this.task = null; this.again = false;
    clearTimeout(this.expiry); clearTimeout(this.cooldownTimer); this.clearPulse(); this.sheet = false; this.busy = false;
    this.preferences = defaults(); this.incoming = []; this.outgoing = [];
    this.seen?.clear(); this.resolved?.clear(); this.cooldowns?.clear(); this.sendKeys?.clear();
    this.root.replaceChildren(); this.lastHTML = ''; this.knockBusy = false;
  }
  apply(snapshot) {
    this.preferences = snapshot.preferences || defaults();
    this.incoming = snapshot.incoming.filter(item => !this.resolved.has(item.id)); this.outgoing = snapshot.outgoing;
    clearTimeout(this.expiry);
    const deadlines = [...this.incoming, ...this.outgoing].map(item => item.expiresAt).filter(at => at > Date.now());
    if (deadlines.length) this.expiry = setTimeout(() => { this.render(); this.refresh(); }, Math.max(10, Math.min(...deadlines) - Date.now() + 20));
    this.render(); this.sync(); this.syncSettings();
  }
  async refresh() {
    if (!this.token || this.token !== this.state.token) return;
    if (this.task) { this.again = true; return this.task; }
    const token = this.token, revision = this.revision;
    const task = (async () => {
      do {
        this.again = false;
        try { const value = await this.api('/same-page'); if (token === this.token && revision === this.revision) this.apply(value); }
        catch (_) { /* Interaction refresh must not interrupt typing or reconnect. */ }
      } while (this.again && token === this.token && revision === this.revision);
    })();
    this.task = task;
    try { await task; } finally { if (this.task === task) this.task = null; }
  }
  html(value) { if (this.lastHTML === value) return; this.lastHTML = value; this.root.innerHTML = value; }
  activeIncoming() { return this.incoming.filter(item => item.expiresAt > Date.now()); }
  render() {
    if (!this.token || !this.state.me || document.hidden || this.state.active?.type === 'room') { this.html(''); return; }
    const incoming = this.activeIncoming(), h = this.escape;
    if (this.sheet) {
      this.html(`<div class="same-page-shade" data-same-page="close"></div><section class="same-page-sheet" role="dialog" aria-modal="true" aria-label="同页邀请"><header><strong>同页邀请</strong><button data-same-page="close" aria-label="关闭同页邀请">×</button></header><div class="same-page-inbox">${incoming.length ? incoming.map(item => this.card(item)).join('') : '<p>暂时没有邀请。打开好友聊天，可以邀请对方来坐一会儿。</p>'}${this.outgoing.filter(item => item.expiresAt > Date.now()).map(item => `<p>${h(item.to.nickname)} · ${item.status === 'accepted' ? '已接受，等你来同页' : '邀请已送达'}${item.status === 'accepted' ? `<button data-same-page="join" data-id="${h(item.conversationId)}">进入聊天</button>` : ''}</p>`).join('')}</div>${this.settingsHTML()}</section>`);
    } else {
      const item = this.preferences.inviteAlerts ? incoming.find(item => !(this.state.view === 'live' && this.state.active?.id === item.conversationId && this.state.bothPresent)) : null;
      this.html(item ? `<aside class="same-page-banner" aria-label="收到同页邀请">${this.card(item)}</aside>` : '');
    }
  }
  card(item) {
    const h = this.escape;
    return `<div class="same-page-card"><strong>${h(item.from.nickname)}</strong><p>邀请你来同页坐一会儿</p><div><button data-same-page="ignore" data-id="${h(item.id)}">忽略</button><button class="same-page-accept" data-same-page="accept" data-id="${h(item.id)}">去同页</button></div></div>`;
  }
  settingsHTML({showHint=true} = {}) {
    return `<div class="same-page-settings">${[['inviteAlerts','同页邀请提醒'],['knocksEnabled','接收和发送星光'],['knockHaptics','星光触感']].map(([key,label]) => `<div class="settings-row"><span>${label}</span><button type="button" class="switch ${this.preferences[key] ? 'on' : ''}" role="switch" aria-checked="${this.preferences[key]}" aria-label="${label}" data-same-page="preference" data-key="${key}"></button></div>`).join('')}${showHint?'<small>长按对方纸页空白处，送出星光。仅在双方同页时生效；关闭邀请提醒后，仍可在这里查看邀请。</small>':''}</div>`;
  }
  syncSettings() {
    document.querySelectorAll('[data-same-page="preference"]').forEach(button => {
      const value = this.preferences[button.dataset.key]; button.classList.toggle('on', value); button.setAttribute('aria-checked', String(value));
    });
  }
  sync() {
    this.stars.sync();
    this.render();
  }
  starDisplayAllowed() {return !!this.token && !document.hidden && !this.sheet && this.state.connected && this.state.view === 'live' && this.state.active?.status === 'active' && !!this.state.active?.peer && this.preferences.knocksEnabled;}
  starAllowed() {return this.starDisplayAllowed() && this.state.bothPresent;}
  clearPulse() {
    this.stars?.clear();
  }
  async sendStars(point) {
    const id=this.state.active?.id;
    if(!id||!this.starAllowed()||this.knockBusy||Date.now()<(this.cooldowns.get(id)||0))return;
    const token=this.token,nav=this.navigationKey(),current=()=>token===this.token&&token===this.state.token;
    this.knockBusy=true;this.cooldowns.set(id,Date.now()+4000);this.stars.play(true,point);
    try{await this.api(`/conversations/${id}/paper-knock`,{method:'POST',body:{clientId:this.clientId,clientKey:this.uuid(),point},timeoutMs:2000});}
    catch(error){if(current()&&nav===this.navigationKey())this.toast(error.message);}
    finally{if(current()){this.knockBusy=false;this.cooldownTimer=setTimeout(()=>this.sync(),4000);}}
  }
  event(event) {
    if (event.type === 'same-page.changed') { this.refresh(); return true; }
    if (event.type !== 'paper.knock') return false;
    const data = event.data;
    if (!Number.isFinite(Date.parse(data.createdAt))) return true;
    // SSE stars are live-only; comparing unrelated device clocks drops valid
    // interactions. Visibility, live presence and event IDs bound reception.
    if (!data.eventId || this.seen.has(data.eventId) || data.userId === this.state.me?.id || data.conversationId !== this.state.active?.id || !this.starDisplayAllowed()) return true;
    this.seen.add(data.eventId); if (this.seen.size > 64) this.seen.delete(this.seen.values().next().value);
    this.stars.play(false,data.point||{x:.5,y:.62}); return true;
  }
  open() { if (this.state.active?.type === 'room') return; this.focusBefore = document.querySelector('#draft-input') || document.activeElement; this.dismissMenus(); this.sheet = true; this.render(); this.root.querySelector('.same-page-sheet [data-same-page="close"]')?.focus(); this.refresh(); }
  close() { this.sheet = false; this.render(); if (this.focusBefore?.isConnected) this.focusBefore.focus({preventScroll:true}); }
  async act(button) {
    const action = button.dataset.samePage;
    if (action === 'close') { this.close(); return; }
    if (action === 'inbox') { this.open(); return; }
    if (!this.token || this.token !== this.state.token) return;
    const token = this.token, nav = this.navigationKey(), current = () => token === this.token && token === this.state.token;
    if (this.busy) return;
    this.busy = true; button.disabled = true;
    try {
      if (action === 'invite') {
        this.dismissMenus();
        const id = this.state.active?.type === 'friend' ? this.state.active.id : '';
        if (!id) return;
        let key = this.sendKeys.get(id); if (!key) { key = this.uuid(); this.sendKeys.set(id, key); }
        const result = await this.api(`/conversations/${id}/same-page-invites`, {method:'POST',body:{clientKey:key}});
        if (current()) { this.sendKeys.delete(id); this.toast(result.status === 'expired' ? '上一次邀请已到期，可以重新邀请。' : '邀请已送达，等对方来坐一会儿。'); await this.refresh(); }
      } else if (action === 'accept' || action === 'ignore') {
        const result = await this.api(`/same-page/invitations/${encodeURIComponent(button.dataset.id)}/${action}`,{method:'POST',body:{}});
        if (!current()) return;
        this.resolved.add(button.dataset.id); if (this.resolved.size > 128) this.resolved.delete(this.resolved.values().next().value); this.incoming = this.incoming.filter(item => item.id !== button.dataset.id); this.sheet = false; this.render();
        if (action === 'accept' && nav === this.navigationKey() && this.state.active?.type !== 'room') await this.openConversation(result.conversationId);
        this.refresh();
      } else if (action === 'join') {
        this.close(); await this.openConversation(button.dataset.id);
      } else if (action === 'preference') {
        const key = button.dataset.key;
        const result = await this.api('/same-page/preferences',{method:'POST',body:{[key]:!this.preferences[key]}});
        if (current()) { this.preferences = result; this.sync(); this.syncSettings(); }
      }
    } catch (error) { if (current()) { if (error.status && action === 'invite') this.sendKeys.delete(this.state.active?.id); throw error; } }
    finally { if (current()) { this.busy = false; if (button.isConnected) button.disabled = false; } }
  }
}
