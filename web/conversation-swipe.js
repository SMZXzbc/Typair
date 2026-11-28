// Horizontal movement belongs to a row; vertical scrolling and edge-back stay native.
export class ConversationSwipe {
  constructor(root) {
    this.root = root; this.openId = ''; this.drag = null; this.blockClick = false;
    root.addEventListener('pointerdown', event => {
      this.blockClick = false;
      if (!event.isPrimary) { this.drag = null; return; }
      const row = event.target.closest('.conversation-shell');
      if (!row || !event.target.closest('.conversation') || event.button !== 0 || event.clientX < root.getBoundingClientRect().left + 24) return;
      if (this.openId && this.openId !== row.dataset.id) this.close();
      this.drag = { row, target: row.querySelector('.conversation'), id: event.pointerId, x: event.clientX, y: event.clientY, start: row.dataset.id === this.openId ? -this.width(row) : 0, active: false };
    });
    root.addEventListener('pointermove', event => {
      const drag = this.drag; if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.active) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { this.drag = null; return; }
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        if (dx > 0 && !drag.start) { this.drag = null; return; }
        drag.active = true; drag.target.setPointerCapture(event.pointerId); drag.row.classList.add('dragging');
      }
      event.preventDefault();
      this.position(drag.row, Math.max(-this.width(drag.row), Math.min(0, drag.start + dx)));
    });
    const finish = event => {
      const drag = this.drag; if (!drag || drag.id !== event.pointerId) return;
      this.drag = null; drag.row.classList.remove('dragging');
      if (!drag.active) return;
      this.blockClick = true; setTimeout(() => { this.blockClick = false; }, 350);
      const offset = Number(drag.row.dataset.offset || 0);
      if (event.type !== 'pointercancel' && -offset > this.width(drag.row) * .25) this.open(drag.row); else this.close();
    };
    root.addEventListener('pointerup', finish); root.addEventListener('pointercancel', finish);
    root.addEventListener('click', event => {
      const front = event.target.closest('.conversation');
      if (front && (this.blockClick || this.openId)) { event.preventDefault(); event.stopImmediatePropagation(); this.close(); }
      else if (this.openId && !event.target.closest('.conversation-actions')) this.close();
    }, true);
    root.addEventListener('contextmenu', event => {
      const row = event.target.closest('.conversation-shell');
      if (!row) return;
      event.preventDefault();
      if (!event.target.closest('.unread-badge')) {
        this.open(row);
        row.querySelector('.conversation-actions button')?.focus();
      }
    });
    root.addEventListener('keydown', event => {
      if (event.key === 'Escape') { this.close(); return; }
      const row = event.target.closest('.conversation-shell');
      if (row && event.key === 'ArrowRight') { event.preventDefault(); this.close(); return; }
      if (row && ['ArrowLeft','ContextMenu'].includes(event.key)) { event.preventDefault(); this.open(row); row.querySelector('.conversation-actions button')?.focus(); }
    });
    root.addEventListener('scroll', () => { if (!this.drag?.active) this.close(); }, true);
  }
  width(row) { return Math.min(244, row.getBoundingClientRect().width * .9); }
  position(row, offset) {
    offset = Math.min(0, offset);
    row.dataset.offset = String(offset); row.classList.toggle('is-open', offset !== 0);
    row.style.setProperty('--swipe-offset', offset + 'px'); row.style.setProperty('--action-width', this.width(row) + 'px');
    row.querySelectorAll('.conversation-actions button').forEach(button => { button.tabIndex = offset ? 0 : -1; });
    row.querySelector('.conversation-actions')?.setAttribute('aria-hidden', String(!offset));
    row.querySelector('.conversation')?.setAttribute('aria-expanded', String(Boolean(offset)));
  }
  open(row) { this.close(); this.openId = row.dataset.id; this.position(row, -this.width(row)); }
  close() { this.root.querySelectorAll('.conversation-shell.is-open').forEach(row => this.position(row, 0)); this.openId = ''; }
  sync() { const row = [...this.root.querySelectorAll('.conversation-shell')].find(row => row.dataset.id === this.openId); if (row) this.position(row, -this.width(row)); else this.openId = ''; }
}
