// Ephemeral paper interaction. No message, draft, input node, or focus is replaced.
export class PaperStarsUI {
  constructor({allowed,canSend=allowed,key,onSend,reduced,haptics}) {
    Object.assign(this,{allowed,canSend,key,onSend,reduced,haptics});this.animations=new Set();this.timers=new Set();
    this.seenHint=false;try{this.seenHint=localStorage.getItem('typair:paper-stars-seen')==='1';}catch(_){}
    document.addEventListener('pointerdown',event=>this.down(event),{passive:false});
    document.addEventListener('pointermove',event=>this.move(event));
    document.addEventListener('pointerup',()=>this.cancelHold());
    document.addEventListener('pointercancel',()=>this.cancelHold());
    window.addEventListener('blur',()=>this.cancelHold());
    document.addEventListener('contextmenu',event=>{if(this.holding || this.firedUntil>Date.now()&&this.blank(event.clientX,event.clientY)){event.preventDefault();}});
  }
  blank(x,y) {
    const panel=document.getElementById('peer-panel'),text=document.getElementById('peer-text'),scroller=document.getElementById('chat-peer-scroll');
    if(!panel||!text||!scroller)return null;
    const box=panel.getBoundingClientRect(),content=text.getBoundingClientRect(),readingArea=scroller.getBoundingClientRect();
    const top=Math.max(readingArea.top+8,content.bottom+10),bottom=readingArea.bottom-7;
    if(box.width<40||x<box.left+12||x>box.right-12||y<top||y>bottom)return null;
    return {x:(x-box.left)/box.width,y:(y-box.top)/box.height};
  }
  down(event) {
    this.cancelHold();
    if(!event.isPrimary||event.button!==0||!this.canSend()||!event.target.closest('#peer-panel')||event.target.closest('button,a,input,textarea,img,video,audio,[data-sticker-slot]'))return;
    const point=this.blank(event.clientX,event.clientY);if(!point)return;
    // Prevent a blank-page press from blurring the writer; pan-y still cancels it on scroll.
    event.preventDefault();this.holding={id:event.pointerId,x:event.clientX,y:event.clientY,point,key:this.key()};
    const layer=this.layer(document.getElementById('peer-panel')),box=layer.getBoundingClientRect();
    this.ring=document.createElement('span');this.ring.className='paper-star-hold';this.ring.style.left=(point.x*box.width-19)+'px';this.ring.style.top=(point.y*box.height-19)+'px';layer.append(this.ring);
    if(!this.reduced())this.ringAnimation=this.ring.animate([{transform:'scale(.3)',opacity:.2},{transform:'scale(1)',opacity:.6}],{duration:550,fill:'forwards'});
    this.holdTimer=setTimeout(()=>{
      const holding=this.holding;this.cancelHold();
      if(!holding||!this.canSend()||holding.key!==this.key()||!this.blank(holding.x,holding.y))return;
      this.firedUntil=Date.now()+1000;this.seenHint=true;try{localStorage.setItem('typair:paper-stars-seen','1');}catch(_){}
      document.querySelector('.paper-stars-hint')?.remove();this.onSend(holding.point);
    },550);
  }
  move(event) {if(this.holding&&(event.pointerId!==this.holding.id||Math.hypot(event.clientX-this.holding.x,event.clientY-this.holding.y)>9))this.cancelHold();}
  cancelHold() {clearTimeout(this.holdTimer);this.holding=null;this.ringAnimation?.cancel();this.ringAnimation=null;this.ring?.remove();this.ring=null;}
  layer(panel) {let layer=panel.querySelector('.paper-stars-layer');if(!layer){layer=document.createElement('div');layer.className='paper-stars-layer';layer.setAttribute('aria-hidden','true');panel.append(layer);}return layer;}
  clear() {this.cancelHold();for(const timer of this.timers)clearTimeout(timer);this.timers.clear();for(const animation of this.animations)animation.cancel();this.animations.clear();document.querySelectorAll('.paper-stars-layer,.paper-stars-hint').forEach(node=>node.remove());}
  sync() {
    if(!this.allowed()){this.clear();return;}
    if(this.holding&&this.holding.key!==this.key())this.cancelHold();
    const panel=document.getElementById('peer-panel');if(!panel)return;
    if(this.lastPanel!==panel){this.clear();this.lastPanel=panel;}
    const hint=panel.querySelector('.paper-stars-hint');
    const box=panel.getBoundingClientRect(),readingArea=document.getElementById('chat-peer-scroll')?.getBoundingClientRect();
    const point=readingArea?this.blank(box.left+box.width/2,readingArea.bottom-38):null;
    if(this.seenHint||!point||!this.canSend()){hint?.remove();return;}
    if(!hint){const label=document.createElement('span');label.className='paper-stars-hint';label.textContent='长按空白，送出星光';label.setAttribute('aria-hidden','true');panel.append(label);}
  }
  animate(node,frames,options) {const animation=node.animate(frames,options);this.animations.add(animation);animation.finished.catch(()=>{}).finally(()=>{node.remove();this.animations.delete(animation);});}
  play(own,point={x:.5,y:.62}) {
    if(!this.allowed()||!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)||point.x<0||point.x>1||point.y<0||point.y>1)return;
    const panel=document.getElementById(own?'peer-panel':'self-panel');if(!panel)return;
    const layer=this.layer(panel),box=panel.getBoundingClientRect(),x=Math.max(12,Math.min(box.width-12,point.x*box.width)),y=Math.max(20,Math.min(box.height-12,point.y*box.height));
    if(!own&&this.haptics())navigator.vibrate?.(12);
    layer.classList.add(own?'stars-own':'stars-received');layer.dataset.x=String(point.x);layer.dataset.y=String(point.y);
    if(this.reduced()) {
      const node=document.createElement('span');node.className='paper-star-static';node.textContent='✧';node.style.left=(x-12)+'px';node.style.top=(y-12)+'px';layer.append(node);
      const timer=setTimeout(()=>{node.remove();this.timers.delete(timer);},850);this.timers.add(timer);return;
    }
    for(let i=0;i<6;i++){
      const node=document.createElement('span'),size=10+(i*7)%13,dx=Math.max(10-x,Math.min(box.width-10-x,Math.cos(i*2.4)* (28+i%3*14))),dy=-Math.min(Math.max(0,y-14),50+i*29%75);
      node.className='paper-star-particle'+(i%3===0?' gold':'');node.style.cssText=`width:${size}px;height:${size}px;left:${x-size/2}px;top:${y-size/2}px`;layer.append(node);
      this.animate(node,[{transform:'translate(0,0) rotate(-15deg) scale(.15)',opacity:0},{transform:`translate(${dx*.2}px,${dy*.3}px) rotate(${i*17}deg) scale(1)`,opacity:.92,offset:.2},{transform:`translate(${dx*.8}px,${dy*.85}px) rotate(${40+i*20}deg) scale(.9)`,opacity:.78,offset:.65},{transform:`translate(${dx}px,${dy}px) rotate(${80+i*24}deg) scale(.35)`,opacity:0}],{duration:1650+i%3*100,delay:i%3*55,easing:'cubic-bezier(.18,.6,.25,1)',fill:'both'});
    }
  }
}
