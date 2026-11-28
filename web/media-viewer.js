// URLs come only from the authenticated media loader. This viewer never creates
// public media links or stores image data outside the page's private cache.
export class MediaViewer {
  constructor({ container, load, session, motion }) {
    this.container = container;
    this.load = load;
    this.session = session;
    this.motion = motion;
    this.request = 0;
    this.active = null;
    this.onKey = event => this.keydown(event);
  }

  open(ids, selected, trigger) {
    this.close(false);
    const images = [...new Set(ids.filter(Boolean))];
    if (!images.length || !this.session()) return;
    this.active = { ids: images, index: Math.max(0, images.indexOf(selected)), zoom: 1, session: this.session(), trigger };
    const root = document.createElement('section');
    root.id = 'media-viewer';
    root.className = 'media-viewer';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '查看图片');
    root.innerHTML = `<header class="media-viewer-header"><strong>查看图片</strong><span data-viewer-count aria-live="polite"></span><button type="button" data-viewer="close" aria-label="关闭图片查看">×</button></header>
      <div class="media-viewer-stage" tabindex="0" aria-label="图片查看区域，可滚动查看放大后的图片"><div class="media-viewer-canvas"><img alt="正在读取图片" draggable="false" hidden></div><p class="media-viewer-status" role="status">正在读取图片…</p></div>
      <footer class="media-viewer-footer"><div class="media-viewer-pages"><button type="button" data-viewer="previous" aria-label="上一张图片">‹ 上一张</button><button type="button" data-viewer="next" aria-label="下一张图片">下一张 ›</button></div><label class="media-viewer-zoom">缩放 <input type="range" min="1" max="3" step="0.25" value="1" aria-label="图片缩放"><output>100%</output></label><p>放大后可拖动或滚动查看 · 双击切换缩放</p></footer>`;
    this.root = root;
    this.inertNodes = [...this.container.querySelectorAll('#app,#modal-root,#social-modal-root')].map(node => ({ node, inert: node.inert }));
    this.inertNodes.forEach(({ node }) => { node.inert = true; });
    this.container.append(root);
    this.motion?.overlay(root);
    root.addEventListener('click', event => {
      const action = event.target.closest('[data-viewer]')?.dataset.viewer;
      if (action === 'close') this.close();
      else if (action === 'previous') this.move(-1);
      else if (action === 'next') this.move(1);
    });
    root.querySelector('input').addEventListener('input', event => this.zoom(Number(event.target.value)));
    const stage = root.querySelector('.media-viewer-stage');
    stage.addEventListener('dblclick', event => this.zoom(this.active?.zoom === 1 ? 2 : 1, event));
    stage.style.touchAction = 'none';
    this.touchPoints = new Map();
    stage.addEventListener('pointerdown', event => {
      if(event.pointerType!=='touch'||stage.querySelector('img').hidden)return;
      event.preventDefault();event.stopImmediatePropagation();stage.setPointerCapture(event.pointerId);
      this.touchPoints.set(event.pointerId,{x:event.clientX,y:event.clientY});
      if(this.touchPoints.size===1){this.touchOrigin={x:event.clientX,y:event.clientY,time:Date.now()};this.touchWasPinch=false;}
      if(this.touchPoints.size===2){const [a,b]=[...this.touchPoints.values()];this.touchPinch={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:this.active.zoom};this.touchWasPinch=true;this.lastTouchTap=null;}
    },true);
    stage.addEventListener('pointermove', event => {
      if(event.pointerType!=='touch'||!this.touchPoints.has(event.pointerId))return;
      event.preventDefault();event.stopImmediatePropagation();const previous=this.touchPoints.get(event.pointerId);
      this.touchPoints.set(event.pointerId,{x:event.clientX,y:event.clientY});
      if(this.touchPoints.size===2&&this.touchPinch){const [a,b]=[...this.touchPoints.values()];this.zoom(this.touchPinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,this.touchPinch.distance),{clientX:(a.x+b.x)/2,clientY:(a.y+b.y)/2});}
      else if(this.active.zoom>1){stage.scrollLeft+=previous.x-event.clientX;stage.scrollTop+=previous.y-event.clientY;}
    },true);
    stage.addEventListener('pointerup',event=>{
      if(event.pointerType!=='touch'||!this.touchPoints.has(event.pointerId))return;
      event.preventDefault();event.stopImmediatePropagation();this.touchPoints.delete(event.pointerId);
      if(!this.touchPoints.size){const origin=this.touchOrigin;this.touchOrigin=null;this.touchPinch=null;
        if(!this.touchWasPinch&&origin&&Date.now()-origin.time<700){
          const dx=event.clientX-origin.x,dy=event.clientY-origin.y;
          if(Math.hypot(dx,dy)<10&&Date.now()-origin.time<300){
            const previous=this.lastTouchTap;
            if(previous&&Date.now()-previous.time<350&&Math.hypot(previous.x-event.clientX,previous.y-event.clientY)<24){this.lastTouchTap=null;this.zoom(this.active.zoom===1?2:1,event);}
            else this.lastTouchTap={x:event.clientX,y:event.clientY,time:Date.now()};
          }else if(this.active?.zoom===1&&Math.abs(dx)>80&&Math.abs(dy)<Math.abs(dx)*.5)this.move(dx<0?1:-1);
        }
      }
    },true);
    stage.addEventListener('pointercancel',()=>{this.touchPoints.clear();this.touchOrigin=null;this.touchPinch=null;},true);
    stage.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || stage.querySelector('img').hidden) return;
      if (this.active?.zoom > 1 && event.pointerType !== 'touch') {
        event.preventDefault();
        this.pan = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop };
        stage.setPointerCapture(event.pointerId); stage.dataset.dragging = 'true';
      } else this.swipe = { x: event.clientX, y: event.clientY, time: Date.now() };
    });
    stage.addEventListener('pointermove', event => {
      const pan = this.pan;
      if (!pan || pan.pointerId !== event.pointerId) return;
      stage.scrollLeft = pan.left + pan.x - event.clientX;
      stage.scrollTop = pan.top + pan.y - event.clientY;
    });
    stage.addEventListener('pointerup', event => {
      if (this.pan?.pointerId === event.pointerId) { this.stopPan(); return; }
      const from = this.swipe; this.swipe = null;
      if (!from || this.active?.zoom !== 1 || Date.now() - from.time > 700) return;
      const dx = event.clientX - from.x, dy = event.clientY - from.y;
      if (Math.abs(dx) > 80 && Math.abs(dy) < Math.abs(dx) * 0.5) this.move(dx < 0 ? 1 : -1);
    });
    stage.addEventListener('pointercancel', () => { this.swipe = null; this.stopPan(); });
    stage.addEventListener('lostpointercapture', () => this.stopPan());
    document.addEventListener('keydown', this.onKey);
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(stage);
    root.querySelector('[data-viewer=close]').focus({ preventScroll: true });
    this.reload();
  }

  async reload() {
    const active = this.active, root = this.root, request = ++this.request;
    if (!active || !root) return;
    if (active.session !== this.session()) { this.close(false); return; }
    const img = root.querySelector('img'), status = root.querySelector('[role=status]');
    this.stopPan(); this.swipe = null;
    this.motion?.cancelTree(img);
    img.hidden = true; img.removeAttribute('src');
    status.hidden = false; status.textContent = '正在读取图片…';
    active.zoom = 1;
    root.querySelector('.media-viewer-stage').scrollTo(0, 0);
    this.updateControls();
    const current = () => this.active === active && this.root === root && request === this.request && active.session === this.session();
    try {
      const url = await this.load(active.ids[active.index]);
      if (!current()) return;
      if (!url) throw new Error('图片已不可访问');
      img.src = url;
      await img.decode();
      if (!current()) return;
      img.alt = `第 ${active.index + 1} 张图片`;
      img.hidden = false; status.hidden = true;
      this.layout();
      this.motion?.animate(img, [{ opacity: 0.35 }, { opacity: 1 }], { duration: 150 });
    } catch (error) {
      if (!current()) return;
      img.removeAttribute('src'); img.hidden = true;
      status.textContent = error.message || '图片暂时无法读取，请稍后重试。';
      this.updateControls();
    }
  }

  invalidate() {
    if (!this.active) return;
    // Remove pixels synchronously, before a fresh authorization request starts.
    const img = this.root?.querySelector('img');
    if (img) { img.hidden = true; img.removeAttribute('src'); }
    this.reload();
  }

  move(delta) {
    if (!this.active) return;
    const index = this.active.index + delta;
    if (index < 0 || index >= this.active.ids.length) return;
    this.active.index = index;
    this.reload();
  }

  updateControls() {
    if (!this.root || !this.active) return;
    const { ids, index, zoom } = this.active;
    this.root.querySelector('[data-viewer-count]').textContent = ids.length > 1 ? `${index + 1} / ${ids.length}` : '';
    this.root.querySelector('.media-viewer-pages').hidden = ids.length < 2;
    this.root.querySelector('[data-viewer=previous]').disabled = index === 0;
    this.root.querySelector('[data-viewer=next]').disabled = index === ids.length - 1;
    this.root.querySelector('input').value = String(zoom);
    this.root.querySelector('output').textContent = `${Math.round(zoom * 100)}%`;
    this.root.querySelector('input').disabled = this.root.querySelector('img').hidden;
  }

  zoom(value, point) {
    if (!this.active || !this.root || this.root.querySelector('img').hidden || !Number.isFinite(value)) return;
    const stage = this.root.querySelector('.media-viewer-stage'), img = stage.querySelector('img');
    const box = stage.getBoundingClientRect(), before = img.getBoundingClientRect();
    const x = point?.clientX ?? box.left + stage.clientWidth / 2;
    const y = point?.clientY ?? box.top + stage.clientHeight / 2;
    const imageX = Math.max(0, Math.min(1, (x - before.left) / before.width));
    const imageY = Math.max(0, Math.min(1, (y - before.top) / before.height));
    this.stopPan();
    this.active.zoom = Math.max(1, Math.min(3, value));
    this.layout();
    const after = img.getBoundingClientRect();
    stage.scrollLeft += after.left + imageX * after.width - x;
    stage.scrollTop += after.top + imageY * after.height - y;
  }

  stopPan() {
    const stage = this.root?.querySelector('.media-viewer-stage');
    const pointerId = this.pan?.pointerId;
    this.pan = null;
    if (stage) {
      delete stage.dataset.dragging;
      if (pointerId !== undefined && stage.hasPointerCapture(pointerId)) stage.releasePointerCapture(pointerId);
    }
  }

  layout() {
    if (!this.active || !this.root) return;
    const stage = this.root.querySelector('.media-viewer-stage'), canvas = stage.firstElementChild, img = stage.querySelector('img');
    if (img.hidden || !img.naturalWidth) return;
    const scale = Math.min((stage.clientWidth - 24) / img.naturalWidth, (stage.clientHeight - 24) / img.naturalHeight, 1);
    const width = Math.max(1, Math.round(img.naturalWidth * scale * this.active.zoom));
    const height = Math.max(1, Math.round(img.naturalHeight * scale * this.active.zoom));
    img.style.width = `${width}px`; img.style.height = `${height}px`;
    canvas.style.width = `${Math.max(stage.clientWidth, width + 24)}px`;
    canvas.style.height = `${Math.max(stage.clientHeight, height + 24)}px`;
    stage.dataset.zoomed = String(this.active.zoom > 1);
    this.updateControls();
  }

  keydown(event) {
    if (!this.active) return;
    if (event.key === 'Escape') { event.preventDefault(); this.close(); return; }
    if (event.key === 'Tab') {
      const nodes = [...this.root.querySelectorAll('button:not(:disabled),input:not(:disabled),[tabindex="0"]')].filter(node => node.getClientRects().length);
      const first = nodes[0], last = nodes.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    if (event.target.matches('input')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); this.move(event.key === 'ArrowLeft' ? -1 : 1); }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); this.zoom(this.active.zoom + 0.25); }
    if (event.key === '-') { event.preventDefault(); this.zoom(this.active.zoom - 0.25); }
  }

  close(restoreFocus = true) {
    const trigger = this.active?.trigger;
    this.stopPan(); this.swipe = null; this.touchPoints?.clear(); this.touchPinch = null; this.lastTouchTap = null;
    this.active = null; this.request++;
    this.observer?.disconnect(); this.observer = null;
    this.root?.querySelector('img')?.removeAttribute('src');
    this.motion?.cancelTree(this.root);
    this.root?.remove(); this.root = null;
    document.removeEventListener('keydown', this.onKey);
    this.inertNodes?.forEach(({ node, inert }) => { node.inert = inert; });
    this.inertNodes = [];
    if (restoreFocus && trigger?.isConnected) trigger.focus({ preventScroll: true });
  }
}
