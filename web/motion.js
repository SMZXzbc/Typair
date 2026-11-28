// Small, cancellable effects on the current authorized DOM only. Never retain a
// screenshot, cloned page, or outgoing private content to finish a transition.
export class MotionController {
  constructor({ container, enabled }) {
    this.container = container;
    this.preference = enabled;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.running = new Map();
    this.route = null;
    this.reduced.addEventListener('change', () => this.sync());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancelTree(); });
    this.sync();
  }

  sync() {
    const enabled = this.preference() && !this.reduced.matches;
    const preference = enabled ? 'on' : 'off';
    if (document.body.dataset.motion !== preference) document.body.dataset.motion = preference;
    if (!enabled) this.cancelTree();
    for (const [animation, entry] of this.running) if (!entry.node.isConnected) this.stop(animation, entry);
    return enabled && !document.hidden;
  }

  stop(animation, entry = this.running.get(animation)) {
    this.running.delete(animation);
    animation.cancel();
    if (entry?.particle) entry.node.remove();
  }

  cancelTree(root = this.container) {
    for (const [animation, entry] of this.running) {
      if (root === this.container || root === entry.node || root?.contains(entry.node)) this.stop(animation, entry);
    }
  }

  animate(node, frames, options = {}, particle = false) {
    if (!node?.isConnected || !this.sync() || !node.animate) { if (particle) node?.remove(); return; }
    // Repeated feedback replaces its previous effect instead of building a queue.
    for (const [animation, entry] of this.running) if (entry.node === node) this.stop(animation, entry);
    const animation = node.animate(frames, { duration: 190, easing: 'cubic-bezier(.2,.75,.25,1)', ...options });
    const entry = { node, particle };
    this.running.set(animation, entry);
    animation.finished.then(() => { this.running.delete(animation); if (particle) node.remove(); }, () => {});
    return animation;
  }

  page(key, { ready = true } = {}) {
    this.sync();
    const app = this.container.querySelector('#app');
    if (app && app.dataset.motionRoute !== key) app.dataset.motionRoute = key;
    if (key !== this.route) {
      this.pendingPage = { key, previous: this.route };
      this.route = key;
      this.cancelTree(app);
    }
    if (!ready || this.pendingPage?.key !== key) return;
    const { previous } = this.pendingPage;
    this.pendingPage = null;
    // The confirmed cold-start animation owns its complete reveal sequence.
    if (!previous || this.container.querySelector('#brand-splash')) return;
    if (previous.startsWith('auth:') && key.startsWith('home:')) {
      for (const node of app.querySelectorAll('.page-content,.tabs,.home-heading h1,.my-identity,.home-plus')) this.animate(node,
        [{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],{duration:220});
      return;
    }
    const tabs = ['home:chats', 'home:friends', 'home:settings'];
    const from = tabs.indexOf(previous), to = tabs.indexOf(key);
    const back = to >= 0 && from < 0 || key.startsWith('live:') && previous.startsWith('history:');
    const profileFromHome = previous.startsWith('home:') && key.startsWith('social:profile:');
    const x = profileFromHome ? -Math.max(1, this.container.clientWidth) : from >= 0 && to >= 0 ? Math.sign(to - from) * 12 : back ? -9 : 9;
    const content = app?.querySelector('.page-content,.social-scroll,#live-surface,.history-page,.auth-canvas,.social-state,.error-state');
    this.animate(content, [{ opacity: profileFromHome ? 1 : 0.55, transform: `translate3d(${x}px,${profileFromHome ? 0 : 4}px,0)` }, { opacity: 1, transform: 'translate3d(0,0,0)' }], { duration: profileFromHome ? 240 : 210 });
    if (from >= 0 && to >= 0) this.animate(app.querySelector('.tab.active svg'), [
      { transform: 'translateY(1px) scale(.91)' }, { transform: 'translateY(-1px) scale(1.07)', offset: .6 }, { transform: 'none' }
    ], { duration: 220 });
  }

  overlay(root, kind = 'sheet') {
    const backdrop = root?.querySelector('.modal-overlay,.home-menu-overlay');
    const surface = root?.querySelector('.modal,.home-actions-menu') || root;
    this.animate(backdrop, [{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
    this.animate(surface, kind === 'menu'
      ? [{ opacity: 0, transform: 'translate3d(0,-5px,0) scale(.96)', transformOrigin: 'top right' }, { opacity: 1, transform: 'none', transformOrigin: 'top right' }]
      : [{ opacity: 0.65, transform: 'translate3d(0,18px,0)' }, { opacity: 1, transform: 'none' }], { duration: 200 });
  }

  toast(node) {
    this.animate(node, [{ opacity: 0, translate: '0 5px', scale: '.97' }, { opacity: 1, translate: '0 0', scale: '1' }], { duration: 180 });
  }

  confirm(panel) {
    if (!panel || !this.sync()) return;
    panel.querySelectorAll('.motion-particle').forEach(node => { this.cancelTree(node); node.remove(); });
    const ring = document.createElement('span');
    ring.className = 'motion-confirm-ring motion-particle'; ring.setAttribute('aria-hidden', 'true');
    panel.append(ring);
    this.animate(ring, [{ opacity: .5, transform: 'scale(.45)' }, { opacity: 0, transform: 'scale(1.55)' }], { duration: 490 }, true);
    for (let i = 0; i < 6; i++) {
      const star = document.createElement('span');
      star.className = 'motion-star motion-particle'; star.textContent = ['✦', '✧', '⋆'][i % 3]; star.setAttribute('aria-hidden', 'true');
      star.style.setProperty('--star-x', `${18 + i * 12}%`);
      panel.append(star);
      this.animate(star, [
        { opacity: 0, transform: 'translate3d(0,4px,0) scale(.65)' },
        { opacity: .9, transform: `translate3d(${(i - 2.5) * 3}px,-12px,0) scale(1)`, offset: .3 },
        { opacity: 0, transform: `translate3d(${(i - 2.5) * 8}px,-43px,0) scale(.8)` }
      ], { duration: 640, delay: i * 18 }, true);
    }
  }

  reaction(panel, symbol) {
    if (!panel || !this.sync()) return;
    const node = document.createElement('span'); node.className = 'motion-reaction motion-particle'; node.textContent = symbol; node.setAttribute('aria-hidden', 'true'); panel.append(node);
    this.animate(node, [{ opacity: 0, transform: 'translateY(3px) scale(.65)' }, { opacity: 1, transform: 'translateY(-10px) scale(1.08)', offset: .3 }, { opacity: 0, transform: 'translateY(-38px) scale(1)' }], { duration: 620 }, true);
  }
}
