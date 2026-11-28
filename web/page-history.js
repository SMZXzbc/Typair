// Browser entries contain route identifiers only; drafts, tokens and content
// remain in memory. Returning to an existing page consumes its history entry.
export class PageHistory {
  constructor({ restore, closeOverlay }) {
    this.restore = restore;
    this.closeOverlay = closeOverlay;
    this.session = `${Date.now()}-${Math.random()}`;
    this.entries = [];
    this.index = -1;
    this.applying = false;
    this.expected = null;
    window.addEventListener('popstate', event => this.pop(event));
  }
  key(route) { return [route.view, route.tab || '', route.settingsSection || '', route.conversationId || '', route.profileId || ''].join(':'); }
  state(index) { return { typair: this.session, index }; }
  sync(route) {
    if (this.applying || !route) return;
    const key = this.key(route), current = this.entries[this.index];
    if (current && this.key(current) === key) return;
    if (this.index < 0) {
      this.entries = [route]; this.index = 0;
      history.replaceState(this.state(0), ''); return;
    }
    if (current.view === 'home' && route.view === 'home' && !current.settingsSection && !route.settingsSection) {
      this.entries[this.index] = route; history.replaceState(this.state(this.index), ''); return;
    }
    let previous = -1;
    for (let i = this.index - 1; i >= 0; i--) if (this.key(this.entries[i]) === key) { previous = i; break; }
    if (previous >= 0) {
      const distance = previous - this.index;
      this.index = previous; this.expected = previous; history.go(distance); return;
    }
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push(route); ++this.index; history.pushState(this.state(this.index), '');
  }
  async pop(event) {
    const state = event.state;
    if (state?.typair !== this.session || !this.entries[state.index]) return;
    if (this.expected === state.index) { this.expected = null; return; }
    if (this.closeOverlay?.(this.entries[state.index])) {
      this.expected = this.index; history.go(this.index - state.index); return;
    }
    this.index = state.index; this.applying = true;
    try { await this.restore(this.entries[this.index]); }
    finally { this.applying = false; }
  }
  reset() { this.entries = []; this.index = -1; this.expected = null; }
  forgetConversation(id) { this.entries = this.entries.map(route => route.conversationId === id ? {view:'home',tab:'chats',conversationId:'',profileId:''} : route); }
}
