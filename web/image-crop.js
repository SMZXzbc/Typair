// The preview and exported pixels use the same transform. No uploads occur here.
export class CropGeometry {
  constructor(width, height, frameWidth, frameHeight) {
    this.width = width; this.height = height; this.zoom = 1; this.x = 0; this.y = 0;
    this.frameWidth = frameWidth; this.frameHeight = frameHeight;
  }
  get base() { return Math.max(this.frameWidth / this.width, this.frameHeight / this.height); }
  get scale() { return this.base * this.zoom; }
  clamp() {
    const x = Math.max(0, (this.width * this.scale - this.frameWidth) / 2);
    const y = Math.max(0, (this.height * this.scale - this.frameHeight) / 2);
    this.x = Math.max(-x, Math.min(x, this.x)); this.y = Math.max(-y, Math.min(y, this.y));
  }
  zoomAt(zoom, x = 0, y = 0) {
    const next = Math.max(1, Math.min(8, zoom)), ratio = next / this.zoom;
    this.x = x - (x - this.x) * ratio; this.y = y - (y - this.y) * ratio;
    this.zoom = next; this.clamp();
  }
  pan(x, y) { this.x += x; this.y += y; this.clamp(); }
  resize(width, height) {
    const scale = this.scale; this.frameWidth = width; this.frameHeight = height;
    this.zoom = Math.max(1, Math.min(8, scale / this.base)); this.clamp();
  }
  rect() {
    const width = this.frameWidth / this.scale, height = this.frameHeight / this.scale;
    return { x: Math.max(0, (this.width - width) / 2 - this.x / this.scale), y: Math.max(0, (this.height - height) / 2 - this.y / this.scale), width, height };
  }
}

export class ImageCropper {
  constructor(canvas, image, { aspect = 1, circle = false } = {}) {
    this.canvas = canvas; this.image = image; this.aspect = aspect; this.circle = circle;
    this.pointers = new Map(); this.events = new AbortController();
    const listen = (name, handler, options = {}) => canvas.addEventListener(name, handler, { ...options, signal: this.events.signal });
    listen('pointerdown', e => this.down(e)); listen('pointermove', e => this.move(e));
    listen('pointerup', e => this.up(e)); listen('pointercancel', e => this.up(e));
    listen('wheel', e => { e.preventDefault(); if(this.locked)return;const p = this.point(e); this.geometry.zoomAt(this.geometry.zoom * Math.exp(-e.deltaY * .002), p.x, p.y); this.draw(); }, { passive: false });
    listen('keydown', e => {
      if(this.locked)return;
      const moves = { ArrowLeft: [-12,0], ArrowRight:[12,0], ArrowUp:[0,-12], ArrowDown:[0,12] };
      if (moves[e.key]) this.geometry.pan(...moves[e.key]);
      else if (['+','=','-'].includes(e.key)) this.geometry.zoomAt(this.geometry.zoom * (e.key === '-' ? 1 / 1.15 : 1.15));
      else if (e.key === '0') this.reset(); else return;
      e.preventDefault(); this.draw();
    });
    this.observer = new ResizeObserver(() => this.layout()); this.observer.observe(canvas); this.layout();
  }
  point(e) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }; }
  layout() {
    const r = this.canvas.getBoundingClientRect(); if (!r.width || !r.height) return;
    const old = this.maxFrame;
    this.width = r.width; this.height = r.height; this.maxFrame = Math.min(r.width - (this.circle ? 40 : 24), (r.height - 44) * this.aspect);
    const frame = this.maxFrame * (this.circle ? .94 : .98);
    if (!this.geometry) this.geometry = new CropGeometry(this.image.naturalWidth, this.image.naturalHeight, frame, frame / this.aspect);
    else this.geometry.resize(this.geometry.frameWidth * this.maxFrame / old, this.geometry.frameHeight * this.maxFrame / old);
    const dpr = Math.min(2, devicePixelRatio || 1); this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr); this.draw();
  }
  handle() { const g = this.geometry, f = this.circle ? Math.SQRT1_2 : 1; return { x: g.frameWidth / 2 * f, y: g.frameHeight / 2 * f }; }
  down(e) {
    if(this.locked)return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault(); this.canvas.focus({preventScroll:true}); this.canvas.setPointerCapture(e.pointerId);
    const p = this.point(e), h = this.handle();
    if (!this.pointers.size && Math.hypot(p.x-h.x,p.y-h.y)<22) this.resizing = { distance: Math.hypot(p.x,p.y), width: this.geometry.frameWidth };
    this.pointers.set(e.pointerId,p); if (this.pointers.size > 1) this.resizing = null;
  }
  move(e) {
    if(this.locked)return;
    if (!this.pointers.has(e.pointerId)) return; e.preventDefault();
    const before = [...this.pointers.values()], old = this.pointers.get(e.pointerId), p = this.point(e);
    this.pointers.set(e.pointerId,p); const now = [...this.pointers.values()], g = this.geometry;
    if (this.resizing) {
      const width = Math.max(Math.min(112,this.maxFrame), Math.min(this.maxFrame, this.resizing.width * Math.hypot(p.x,p.y) / Math.max(1,this.resizing.distance)));
      g.resize(width,width/this.aspect);
    } else if (now.length === 1) g.pan(p.x-old.x,p.y-old.y);
    else if (now.length === 2) {
      const distance = points => Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y);
      const mid = points => ({x:(points[0].x+points[1].x)/2,y:(points[0].y+points[1].y)/2});
      const a=mid(before),b=mid(now);g.zoomAt(g.zoom*distance(now)/Math.max(1,distance(before)),a.x,a.y);g.pan(b.x-a.x,b.y-a.y);
    }
    this.draw();
  }
  up(e) { this.pointers.delete(e.pointerId); this.resizing = null; }
  reset() { if(this.locked)return;this.geometry.zoom=1;this.geometry.x=0;this.geometry.y=0;this.draw(); }
  draw() {
    if (!this.geometry) return; const c=this.canvas,ctx=c.getContext('2d'),g=this.geometry;
    ctx.setTransform(c.width/this.width,0,0,c.height/this.height,this.width/2*c.width/this.width,this.height/2*c.height/this.height);
    ctx.fillStyle='#080809';ctx.fillRect(-this.width/2,-this.height/2,this.width,this.height);
    const w=g.width*g.scale,h=g.height*g.scale;
    ctx.drawImage(this.image,g.x-w/2,g.y-h/2,w,h);ctx.fillStyle='#0009';ctx.fillRect(-this.width/2,-this.height/2,this.width,this.height);
    const frame=()=>{ctx.beginPath();if(this.circle)ctx.ellipse(0,0,g.frameWidth/2,g.frameHeight/2,0,0,Math.PI*2);else ctx.rect(-g.frameWidth/2,-g.frameHeight/2,g.frameWidth,g.frameHeight);};
    ctx.save();frame();ctx.clip();ctx.drawImage(this.image,g.x-w/2,g.y-h/2,w,h);ctx.restore();
    frame();ctx.lineWidth=1.3;ctx.strokeStyle='#fff';ctx.stroke();
    const point=this.handle();ctx.beginPath();ctx.arc(point.x,point.y,7,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
    c.dataset.zoom=g.zoom.toFixed(3);c.dataset.frameWidth=g.frameWidth.toFixed(2);
  }
  export() {
    const rect=this.geometry.rect(),c=document.createElement('canvas');c.width=this.circle?600:1600;c.height=Math.round(c.width/this.aspect);
    c.getContext('2d').drawImage(this.image,rect.x,rect.y,rect.width,rect.height,0,0,c.width,c.height);return c;
  }
  destroy() { this.events.abort();this.observer.disconnect();this.pointers.clear(); }
}
