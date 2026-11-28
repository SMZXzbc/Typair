const rulesKey = 'typair:sentence-challenge-rules';
const target = 30;

export class SentenceChallenge {
  constructor({ root, state, api, clientId, onMode, onPresence, showRules, toast, recent, messageLabel }) {
    Object.assign(this, { root, state, api, clientId, onMode, onPresence, showRules, toast, recent, messageLabel });
    this.reset();
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-challenge-action]');
      if (button && !button.disabled) this.act(button.dataset.challengeAction, Number(button.dataset.level));
    });
    root.addEventListener('input', event => {
      if (event.target.id !== 'challenge-input') return;
      this.draft = event.target.value;
      this.error = '';
      this.draw();
    });
  }

  reset() {
    this.peerVisit = this.seenPeerVisit = '';
    this.serial = (this.serial || 0) + 1;
    this.epoch = (this.epoch || 0) + 1;
    this.id = this.token = '';
    this.open = this.ready = this.busy = this.connected = false;
    this.game = null;
    this.total = 1;
    this.completed = 0;
    this.workCount = 0;
    this.replaySupported = false;
    this.view = 'play';
    this.chatOpen = false;
    this.clearChatAlert();
    this.works = null;
    this.worksLoading = false;
    this.worksSerial = (this.worksSerial || 0) + 1;
    this.workLevel = 0;
    this.selectedWork = '';
    this.worksError = '';
    this.gap = 0;
    this.draft = this.error = '';
    this.suspendedDraft = null;
  }

  joinReminderHTML(icon) {
    return `<div class="challenge-join-reminder" hidden>
      <span class="challenge-join-icon" aria-hidden="true">${icon}</span>
      <span class="challenge-join-title" role="status"></span>
      <button type="button" data-challenge-action="join">去扩写</button>
    </div>`;
  }

  setPeerVisit(visit) {
    if (!this.state.connected || document.hidden || !this.valid(this.state.active?.id, this.state.token)) visit = '';
    if (visit === this.peerVisit) return;
    this.peerVisit = visit;
    if (visit && this.open) this.seenPeerVisit = visit;
    this.drawJoinReminder();
  }

  drawJoinReminder() {
    const notice = this.root.querySelector('.challenge-join-reminder');
    if (!notice) return;
    notice.hidden = !this.peerVisit || this.open;
    notice.querySelector('button').disabled = this.busy;
    if (!notice.hidden) {
      const title = notice.querySelector('.challenge-join-title');
      const text = `${this.state.active?.peer?.nickname || '对方'}在扩写`;
      if (title.textContent !== text) title.textContent = text;
    }
    const entry = this.root.querySelector('[data-challenge-action="open"]');
    entry.dataset.peerChallenge = String(!!this.peerVisit && this.peerVisit !== this.seenPeerVisit && !this.open);
  }

  async joinPeer() {
    const { id, token, epoch, peerVisit } = this;
    if (!peerVisit || !this.valid(id, token)) return;
    if (!this.game) await this.refresh();
    if (this.valid(id, token, epoch) && this.state.connected && peerVisit === this.peerVisit && this.game) this.setOpen(true);
  }

  alertHTML(icon) {
    return `<button type="button" class="challenge-chat-alert" data-challenge-action="chat" aria-controls="challenge-chat-recent self-panel" aria-expanded="false" hidden>
      <span class="challenge-chat-icon" aria-hidden="true">${icon}</span>
      <span class="challenge-chat-alert-copy">
        <strong id="challenge-alert-title">聊天</strong>
        <span id="challenge-alert-preview" hidden></span>
      </span>
      <span id="challenge-alert-action" aria-hidden="true">展开 ›</span>
    </button><span id="challenge-alert-status" role="status"></span>`;
  }

  peerHTML() {
    return `<section id="challenge-peer" class="writing-panel peer-panel challenge-panel" aria-label="一起扩写" hidden>
      <nav class="challenge-nav" aria-label="扩写页面">
        <button type="button" data-challenge-action="play">一起扩写</button>
        <button type="button" data-challenge-action="levels">关卡</button>
        <button type="button" data-challenge-action="works">通关记录</button>
      </nav>
      <div class="panel-head"><strong id="challenge-stage"></strong><span id="challenge-count"></span></div>
      <progress max="30" value="4" aria-label="扩写进度"></progress>
      <p id="challenge-sentence"></p><div id="challenge-library" hidden></div>
      <div class="challenge-actions"><div id="challenge-arrows">
        <button type="button" data-challenge-action="left" aria-label="插入光标左移">←</button>
        <button type="button" data-challenge-action="right" aria-label="插入光标右移">→</button>
      </div><button type="button" data-challenge-action="back">回到聊天</button></div>
    </section>`;
  }

  chatHTML() {
    return `<section id="challenge-chat-recent" aria-label="最近的聊天消息" hidden><div class="challenge-chat-head"><strong>聊天</strong><span id="challenge-chat-turn"></span></div><div id="challenge-chat-messages" role="log" aria-label="最近消息"></div></section>`;
  }

  receivedChat(message) {
    if (!this.open || this.chatOpen || message.conversationId !== this.id || message.senderId === this.state.me?.id) return;
    this.chatUnread++;
    if (!this.chatLatest || message.sequence >= this.chatLatest.sequence) this.chatLatest = message;
  }

  clearChatAlert() {
    this.chatUnread = 0;
    this.chatLatest = null;
  }

  drawChatAlert(live, active, chatting) {
    const button = live.querySelector('[data-challenge-action="chat"]');
    const peer = this.state.active?.peer?.nickname || '对方';
    const key = JSON.stringify([active,chatting,this.chatUnread,this.chatLatest?.id,peer]);
    if (button.dataset.key === key) return;
    button.dataset.key = key;
    button.hidden = !active;
    button.dataset.unread = String(this.chatUnread > 0);
    button.setAttribute('aria-expanded', String(chatting));
    const unread = this.chatUnread > 0;
    const count = this.chatUnread > 99 ? '99+' : this.chatUnread;
    const title = unread ? `${count} 条新消息` : '聊天';
    const excerpt = unread ? this.messageLabel(this.chatLatest).replace(/\s+/gu,' ').trim() : '';
    const preview = live.querySelector('#challenge-alert-preview');
    const status = live.querySelector('#challenge-alert-status');
    live.querySelector('#challenge-alert-title').textContent = title;
    preview.hidden = !unread;
    preview.textContent = unread ? `${peer}：${excerpt || '发来一条消息'}` : '';
    live.querySelector('#challenge-alert-action').textContent = chatting ? '收起 ↑' : unread ? '查看 ›' : '展开 ›';
    const announcement = active && unread ? `${peer}发来消息，${title}。` : '';
    if (status.textContent !== announcement) status.textContent = announcement;
  }

  ownHTML() {
    return `<section id="challenge-own" class="writing-panel self-panel challenge-panel" aria-label="扩写写字区" hidden>
      <div class="panel-head"><span id="challenge-own-label">我</span><span id="challenge-status" role="status"></span></div>
      <textarea id="challenge-input" aria-label="扩写内容" placeholder="接着写…" rows="2" maxlength="8"></textarea><p id="challenge-error" role="alert"></p>
      <p id="challenge-replay-warning" class="challenge-replay-note" hidden>接受后，当前这局扩写的进度将被清除。</p>
      <div class="challenge-compose-actions">
        <button type="button" data-challenge-action="decline">取消邀请</button>
        <button type="button" data-challenge-action="current-work">查看作品</button>
        <button type="button" class="primary" id="challenge-submit" data-challenge-action="turn">补上</button>
      </div>
    </section>`;
  }

  sync() {
    const { active, token, view, connected } = this.state;
    if (view !== 'live' || !active?.peer || active.status !== 'active' || active.admission === 'pending' || !token) {
      if (this.id) this.reset();
      return;
    }
    const changed = this.id !== active.id || this.token !== token;
    const reconnected = connected && !this.connected;
    if (changed) {
      this.reset();
      this.id = active.id;
      this.token = token;
    }
    this.connected = connected;
    if (!connected || document.hidden) this.setPeerVisit('');
    if (connected && (changed || reconnected)) this.refresh();
    this.draw();
  }

  valid(id, token, epoch = this.epoch) {
    return this.epoch === epoch && this.id === id && this.state.active?.id === id && this.token === token && this.state.token === token && this.state.view === 'live';
  }

  async refresh() {
    const { id, token } = this;
    if (!id || !this.valid(id, token)) return;
    const serial = ++this.serial;
    try {
      const snapshot = await this.api(`/conversations/${encodeURIComponent(id)}/sentence-challenge`);
      if (serial !== this.serial || !this.valid(id, token)) return;
      this.ready = true;
      this.apply(snapshot);
    } catch (error) {
      if (serial === this.serial && this.valid(id, token) && [401,403,404,410].includes(error.status)) {
        this.ready = false;
        this.works = null;
        this.setOpen(false);
        this.apply({game:null,completed:0,total:1});
      }
    }
  }

  apply({ game, completed = 0, workCount, total = 1 }) {
    if (game && game.id === this.game?.id && game.revision < this.game.revision) return;
    const count = workCount ?? completed;
    if (this.ready && (completed < this.completed || count < this.workCount)) return;
    const changed = this.workCount !== count;
    this.total = total;
    this.completed = completed;
    this.workCount = count;
    this.replaySupported = workCount !== undefined;
    if (game?.id !== this.game?.id) {
      if (game?.replacesActiveGame && this.game?.status === 'playing') {
        this.suspendedDraft = { id:this.game.id, revision:this.game.revision, text:this.draft, gap:this.gap };
      }
      const saved = this.suspendedDraft;
      if (saved && game?.id === saved.id && game.revision === saved.revision) {
        this.gap = saved.gap;
        this.draft = saved.text;
      } else {
        this.gap = game?.last ? game.last.at + game.last.size : 0;
        this.draft = '';
      }
      if (!game?.replacesActiveGame) this.suspendedDraft = null;
      this.error = '';
    } else if (game?.revision > this.game?.revision && game.last) {
      this.gap = game.last.at + game.last.size;
    }
    const hadGame = !!this.game;
    this.game = game;
    if (!game && this.open) this.setOpen(false);
    else if (this.open && !hadGame) this.onPresence();
    if (changed && this.open && this.view === 'works') this.loadWorks();
    this.draw();
  }

  setOpen(open) {
    if (this.open === open) return;
    this.open = open;
    if (open) {
      this.view = 'play';
      this.seenPeerVisit = this.peerVisit;
    }
    this.chatOpen = false;
    this.clearChatAlert();
    this.onMode(open);
    this.onPresence();
    this.draw();
  }

  draw() {
    const live = this.root.querySelector('#live-surface');
    if (!live) return;
    const select = selector => live.querySelector(selector);
    const entry = select('[data-challenge-action="open"]');
    if (!entry) return;
    this.drawJoinReminder();
    const { game } = this;
    const together = this.state.bothPresent && this.state.connected;
    const pending = game?.status === 'pending';
    const invited = pending && game.invited;
    const playing = game?.status === 'playing';
    const mine = playing && game.myTurn;
    const won = game?.status === 'won';
    entry.disabled = this.busy || (!this.peerVisit && (!this.ready || (!together && !game && !this.completed)));
    const entryLabel = invited ? '扩写邀请' : game && !pending ? '回到扩写' : '一起扩写';
    entry.setAttribute('aria-label', entry.dataset.peerChallenge === 'true' ? `${entryLabel}，对方在扩写` : entryLabel);
    entry.title = entryLabel;
    const active = this.open && this.ready;
    const browsing = active && this.view !== 'play';
    const chatting = active && !browsing && this.chatOpen;
    live.classList.toggle('challenge-open', active);
    live.classList.toggle('challenge-browsing', browsing);
    live.classList.toggle('challenge-chat', chatting);
    select('#challenge-peer').hidden = !active;
    select('#challenge-own').hidden = !active || browsing || chatting;
    select('#challenge-chat-recent').hidden = !chatting;
    this.drawChatAlert(live, active, chatting);
    if (!active) return;

    for (const button of live.querySelectorAll('.challenge-nav button')) {
      button.hidden = this.total < 2 && button.dataset.challengeAction !== 'play';
      button.setAttribute('aria-pressed',String(button.dataset.challengeAction === this.view));
    }
    select('.challenge-nav [data-challenge-action="play"]').textContent = invited && browsing ? '扩写邀请' : '一起扩写';
    const library = select('#challenge-library');
    library.hidden = !browsing;
    select('#challenge-stage').textContent = browsing ? this.view === 'levels' ? '关卡' : this.workLevel ? `第 ${this.workLevel} 关作品` : '通关记录' : `第 ${game?.level || Math.min(this.total,this.completed+1)} 关 / ${this.total}${game?.replay ? ' · 重玩' : ''}`;
    select('#challenge-count').textContent = browsing ? this.view === 'levels' ? `已通关 ${this.completed} / ${this.total}` : this.workLevel ? '' : `${this.workCount} 篇作品` : `${Array.from(game?.text || '').length} / 30 字`;
    select('#challenge-peer progress').hidden = browsing;
    select('#challenge-sentence').hidden = browsing;
    select('#challenge-arrows').hidden = browsing || !mine;
    const invitation = game?.replay ? '对方邀请你重玩本关' : `对方邀请你一起扩写第 ${game?.level} 关`;
    const status = won ? this.completed === this.total && !game.replay ? '50 关全部通关' : '通关成功' : pending ? invited ? invitation : '等待对方接受' : !together ? '等对方回到同页' : !game ? '准备开始' : mine ? '轮到你' : '轮到对方';
    select('#challenge-chat-turn').textContent = chatting ? status : '';
    if (chatting) this.drawChat(select('#challenge-chat-messages'));
    if (browsing) { this.drawLibrary(library); return; }

    const chars = Array.from(game?.text || '');
    const line = select('#challenge-sentence');
    const key = [game?.id, game?.revision, this.gap, mine].join(':');
    if (line.dataset.key !== key) {
      const nodes = [];
      for (let index = 0; index <= chars.length; index++) {
        if (mine && index === this.gap) {
          const caret = document.createElement('span');
          caret.className = 'challenge-caret';
          caret.setAttribute('aria-hidden','true');
          nodes.push(caret);
        }
        if (index === chars.length) break;
        if (game?.last && index >= game.last.at && index < game.last.at + game.last.size) {
          const mark = document.createElement('mark');
          mark.textContent = chars[index];
          nodes.push(mark);
        } else nodes.push(document.createTextNode(chars[index]));
      }
      line.replaceChildren(...nodes);
      line.dataset.key = key;
    }
    select('#challenge-peer progress').value = Math.min(target,chars.length);
    select('[data-challenge-action="left"]').disabled = this.busy || this.gap === 0;
    select('[data-challenge-action="right"]').disabled = this.busy || this.gap === chars.length;
    select('#challenge-own-label').textContent = won ? '已存入通关记录' : '我';
    select('#challenge-own').classList.toggle('challenge-won',won);
    select('#challenge-status').textContent = chatting ? '' : status;
    const input = select('#challenge-input');
    input.hidden = !playing;
    input.readOnly = !mine || !together || this.busy;
    if (input.value !== this.draft) input.value = this.draft;
    select('#challenge-error').textContent = this.error;
    select('#challenge-replay-warning').hidden = !invited || !game.replacesActiveGame;
    const decline = select('[data-challenge-action="decline"]');
    decline.hidden = !pending;
    decline.textContent = invited ? '暂不参加' : '取消邀请';
    decline.disabled = this.busy;
    const submit = select('#challenge-submit');
    select('[data-challenge-action="current-work"]').hidden = !won || this.total < 2;
    submit.hidden = pending && !invited || won && this.completed === this.total;
    submit.dataset.challengeAction = invited ? 'accept' : won ? 'next' : playing ? 'turn' : 'start';
    submit.textContent = invited ? '接受' : won ? (game.replay ? '邀请进入下一关' : '下一关') : playing ? '补上' : '开始';
    submit.disabled = this.busy || !together || (playing && (!mine || !this.draft.trim()));
  }

  drawChat(log) {
    const messages = this.recent().filter(message => message.conversationId === this.id).slice(-6);
    const peer = this.state.active?.peer?.nickname || '对方';
    const key = JSON.stringify([peer,messages.map(message => [message.id,this.messageLabel(message)])]);
    if (log.dataset.key === key) return;
    log.dataset.key = key;
    log.replaceChildren(...messages.map(message => {
      const row = document.createElement('p');
      const name = document.createElement('b');
      name.textContent = message.senderId === this.state.me?.id ? '我' : peer;
      row.append(name, document.createTextNode(this.messageLabel(message)));
      return row;
    }));
    log.scrollTop = log.scrollHeight;
  }

  canAdvance() {
    return this.game?.status === 'won' || (this.game?.status === 'playing' && this.game.replay === true);
  }

  drawLibrary(library) {
    const status = this.game?.status;
    const together = this.state.bothPresent && this.state.connected;
    const replayAvailable = (status === 'playing' || status === 'won') && together && !this.busy;
    const help = this.error || (status === 'pending' ? '正在等待邀请结果。' : !together ? '等对方回到同页就可以邀请。' : status === 'playing' ? '对方接受后，当前关卡的未通关进度将被清除。' : '');
    const switching = this.canAdvance() && this.completed < this.total;
    const switchBlocked = switching && (!together || this.busy);
    const switchNote = switching && !together ? (this.game.replay ? '等对方回到同页后，就可以邀请进入下一关。' : '等对方回到同页后，就可以切换关卡。') : '';
    const key = (this.view === 'levels'
      ? [this.view,this.total,this.completed,switchBlocked,switchNote]
      : [this.view,this.worksSerial,this.worksLoading,this.workLevel,this.selectedWork,this.worksError,this.replaySupported,replayAvailable,help]).join(':');
    if (library.dataset.key === key) return;
    library.dataset.key = key;
    if (this.view === 'levels') {
      library.innerHTML = `${switchNote ? `<p class="challenge-replay-note" role="status">${switchNote}</p>` : ''}<div class="challenge-grid">${Array.from({length:this.total},(_,index) => {
        const level = index + 1;
        const passed = level <= this.completed, locked = level > this.completed+1;
        const disabled = locked || (!passed && switchBlocked);
        return `<button type="button" data-challenge-action="select-level" data-level="${level}" ${disabled?'disabled':''} class="${passed?'passed':locked?'':'current'}" aria-label="第 ${level} 关${passed?'，已通关':locked?'，未解锁':''}">${String(level).padStart(2,'0')}${passed?'<small>已通关</small>':locked?'':'<small>可玩</small>'}</button>`;
      }).join('')}</div>`;
      return;
    }
    library.replaceChildren();
    if (this.workLevel && this.replaySupported) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'primary challenge-replay';
      button.dataset.challengeAction = 'replay';
      button.dataset.level = this.workLevel;
      button.textContent = `邀请重玩第 ${this.workLevel} 关`;
      button.disabled = !replayAvailable;
      library.append(button);
      if (help) {
        const note = document.createElement('p');
        note.className = 'challenge-replay-note';
        note.textContent = help;
        library.append(note);
      }
    }
    if (this.worksError || !this.works?.length) {
      const note = document.createElement('p');
      note.textContent = this.worksError || (this.worksLoading ? '正在读取通关记录…' : '通关后，共同完成的句子会留在这里。');
      library.append(note);
    }
    if (!this.works || this.worksError) return;
    const works = this.works.filter(work => !this.workLevel || work.level === this.workLevel).reverse();
    const openId = works.find(work => work.id === this.selectedWork)?.id;
    for (const [index,work] of works.entries()) {
      const item = document.createElement('details');
      item.open = openId ? work.id === openId : index === 0;
      const title = document.createElement('summary');
      title.textContent = `第 ${work.level} 关${work.attempt > 1 ? ` · 第 ${work.attempt} 次` : ''} · ${Array.from(work.text).length} 字`;
      const seed = document.createElement('p');
      seed.textContent = '起始句 · ' + work.seed;
      const sentence = document.createElement('p');
      sentence.className = 'challenge-work';
      sentence.textContent = work.text;
      const replay = document.createElement('details');
      const replayTitle = document.createElement('summary');
      replayTitle.textContent = '每轮补字';
      const turns = document.createElement('ol');
      for (const move of work.moves) {
        const line = document.createElement('li');
        line.textContent = `${move.own?'你':'对方'}补「${move.text}」`;
        turns.append(line);
      }
      replay.append(replayTitle,turns);
      item.append(title,seed,sentence,replay);
      library.append(item);
    }
  }

  async loadWorks() {
    const { id, token, epoch } = this, serial = ++this.worksSerial;
    if (!this.valid(id,token,epoch)) return;
    this.worksLoading = true;
    this.worksError = '';
    this.draw();
    try {
      const { works } = await this.api(`/conversations/${encodeURIComponent(id)}/sentence-challenge/works`);
      if (serial === this.worksSerial && this.valid(id,token,epoch)) this.works = works;
    } catch (error) {
      if (serial === this.worksSerial && this.valid(id,token,epoch)) this.worksError = error.message;
    } finally {
      if (serial === this.worksSerial && this.valid(id,token,epoch)) { this.worksLoading = false; this.draw(); }
    }
  }

  act(action, level) {
    if (action === 'join' || (action === 'open' && this.peerVisit)) return this.joinPeer();
    if (action === 'chat') {
      this.chatOpen = !this.chatOpen;
      if (this.chatOpen) {
        this.view = 'play';
        this.clearChatAlert();
      }
      this.draw();
      return;
    }
    if (action === 'back') {
      this.setOpen(false);
      this.root.querySelector('[data-challenge-action="open"]')?.focus();
      return;
    }
    if (action === 'open') {
      const go = () => this.game || this.completed ? this.setOpen(true) : this.send('start', true);
      let seen = false;
      try { seen = localStorage.getItem(rulesKey) === '1'; } catch {}
      if (seen) go();
      else this.showRules(() => {
        try { localStorage.setItem(rulesKey,'1'); } catch {}
        if (this.valid(this.id, this.token)) go();
      });
      return;
    }
    if (action === 'play' || action === 'levels' || action === 'works' || action === 'current-work' || action === 'select-level') {
      if (action === 'select-level' && level === this.completed+1 && this.canAdvance()) {
        if (!this.state.bothPresent || !this.state.connected || this.busy) return;
        this.view = 'play';
        this.send('next');
        return;
      }
      this.workLevel = action === 'current-work' ? this.game?.level : action === 'select-level' && level <= this.completed ? level : 0;
      this.selectedWork = action === 'current-work' ? this.game?.id : '';
      this.view = action === 'works' || this.workLevel ? 'works' : action === 'levels' ? 'levels' : 'play';
      if (this.view !== 'play') this.chatOpen = false;
      if (this.view === 'works') this.loadWorks();
      else this.draw();
      return;
    }
    if (action === 'left' || action === 'right') {
      this.gap = Math.max(0, Math.min(Array.from(this.game?.text || '').length, this.gap + (action === 'left' ? -1 : 1)));
      this.draw();
      return;
    }
    this.send(action, false, level);
  }

  async send(action, open = false, level) {
    const { id, token, game, epoch, serial } = this;
    if (!id || this.busy || !this.valid(id, token)) return;
    const text = this.draft.trim();
    if (action === 'turn' && !/^\p{Script=Han}{1,2}$/u.test(text)) {
      this.error = '每次可补 1～2 个汉字';
      this.draw();
      return;
    }
    this.busy = true;
    this.error = '';
    this.draw();
    try {
      const result = await this.api(`/conversations/${encodeURIComponent(id)}/sentence-challenge`, {
        method: 'POST', body: { action, clientId: this.clientId, id: game?.id, revision: game?.revision, gap: this.gap, text, ...(action === 'replay' ? {level} : {}) }
      });
      if (!this.valid(id, token, epoch)) return;
      if (action === 'turn') this.draft = '';
      if (action === 'replay') { this.view = 'play'; this.chatOpen = false; }
      if (serial === this.serial) this.apply(result);
      else this.draw();
      if (open) this.setOpen(true);
      this.refresh();
    } catch (error) {
      if (this.valid(id, token, epoch)) {
        this.error = error.message;
        if (!this.open) this.toast(this.error);
        this.refresh();
      }
    } finally {
      if (this.valid(id, token, epoch)) { this.busy = false; this.draw(); }
    }
  }
}
