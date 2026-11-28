export class UnreadBadgeDrag {
  constructor(root, markRead) {
    this.root = root;
    this.markRead = markRead;
    this.drag = null;

    root.addEventListener('pointerdown', event => {
      const badge = event.target.closest('.unread-badge');
      if (!badge || badge.disabled || this.drag || !event.isPrimary || event.button !== 0) return;
      this.drag = { badge, id: badge.dataset.id, pointer: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0, moved: false };
      // The list can be rebuilt by a message or presence update while the finger is down.
      root.setPointerCapture(event.pointerId);
    });

    root.addEventListener('pointermove', event => {
      const drag = this.drag;
      if (!drag || drag.pointer !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      Object.assign(drag, { dx, dy, moved: true });
      this.sync();
    });

    const finish = event => {
      const drag = this.drag;
      if (!drag || drag.pointer !== event.pointerId) return;
      this.sync();
      if (!this.drag) return;
      this.drag = null;
      if (event.type === 'pointerup' && drag.moved) {
        this.release(drag.badge);
      } else {
        delete drag.badge.dataset.dragging;
        drag.badge.style.removeProperty('translate');
      }
    };
    root.addEventListener('pointerup', finish);
    root.addEventListener('pointercancel', finish);
    root.addEventListener('lostpointercapture', finish);
    root.addEventListener('click', event => {
      const badge = event.target.closest('.unread-badge');
      if (badge && !badge.disabled && event.detail === 0) this.release(badge);
    });
  }

  sync() {
    const drag = this.drag;
    if (!drag) return;
    if (!this.root.contains(drag.badge)) {
      drag.badge = this.root.querySelector(`.unread-badge[data-id="${CSS.escape(drag.id)}"]`);
      if (!drag.badge) { this.drag = null; return; }
    }
    if (drag.moved) {
      drag.badge.dataset.dragging = '';
      drag.badge.style.translate = `${drag.dx}px ${drag.dy}px`;
    }
  }

  async release(badge) {
    badge.disabled = true;
    badge.dataset.released = '';
    await this.markRead(badge.dataset.id);
    if (!badge.isConnected) return;
    // A read request may already have been in flight when the drag ended.
    badge.disabled = false;
    delete badge.dataset.released;
    delete badge.dataset.dragging;
    badge.style.removeProperty('translate');
  }
}
