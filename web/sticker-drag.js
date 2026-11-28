import { stickerOf, stickerAsset } from './chat-catalog.js';
import {resampleTrail,paintTrail} from './sticker-flight.js';
import {safeLanding} from './sticker-play.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export function stickerStage(root) {
  const r = root.getBoundingClientRect();
  return { x:r.x+16, y:r.y+42, width:Math.max(0,r.width-32), height:Math.max(0,r.height-60) };
}
export function stickerFrame(stage, point) {
  if(point.corner)return{x:stage.x+stage.width-46,y:stage.y-36,width:44,height:44};
  const compact=stage.width<172||stage.height<190,width=compact?54:156,height=compact?54:174;
  return { x:stage.x+8+clamp(point.x,0,1)*Math.max(0,stage.width-width-16), y:stage.y+8+clamp(point.y,0,1)*Math.max(0,stage.height-height-16),width,height };
}
export function stickerPoint(stage,x,y) {
  if(stage.width<72||stage.height<72||x<stage.x||x>stage.x+stage.width||y<stage.y||y>stage.y+stage.height)return null;
  const frame=stickerFrame(stage,{x:.5,y:.5}),rx=stage.width-frame.width-16,ry=stage.height-frame.height-16;
  return {x:rx>0?clamp((x-stage.x-8-frame.width/2)/rx,0,1):.5,y:ry>0?clamp((y-stage.y-8-frame.height/2)/ry,0,1):.5};
}

export function textObstacles(root) {
  const input=root.querySelector('textarea');
  if(input){const r=input.getBoundingClientRect(),style=getComputedStyle(input),ctx=document.createElement('canvas').getContext('2d');ctx.font=style.font;const width=Math.max(1,r.width-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0)),line=parseFloat(style.lineHeight)||32;let y=r.y-input.scrollTop,used=0;const out=[];
    for(const char of input.value){const w=ctx.measureText(char).width;if(char==='\n'||used+w>width){out.push({x:r.x,y,width:Math.max(used,8),height:line});y+=line;used=0;if(char==='\n')continue;}used+=w;}out.push({x:r.x,y,width:Math.max(used,8),height:line});return out.filter(o=>o.y+o.height>=r.y&&o.y<r.bottom).map(o=>({...o,y:Math.max(o.y,r.y),height:Math.min(o.height,r.bottom-Math.max(o.y,r.y))}));}
  const text=root.querySelector('#peer-text'),scroll=root.querySelector('.chat-peer-scroll'),out=[];
  if(text&&scroll){const range=document.createRange();range.selectNodeContents(text);const clip=scroll.getBoundingClientRect();for(const r of range.getClientRects())if(r.bottom>clip.y&&r.y<clip.bottom)out.push({x:r.x,y:Math.max(r.y,clip.y),width:r.width,height:Math.min(r.bottom,clip.bottom)-Math.max(r.y,clip.y)});}
  for(const node of root.querySelectorAll('.chat-message-media,.chat-location-card')){const r=node.getBoundingClientRect();out.push({x:r.x,y:r.y,width:r.width,height:r.height});}return out;
}
export function safeStickerPoint(root,x,y,point=null) {
  const stage=stickerStage(root),raw=point||stickerPoint(stage,x,y);if(!raw)return null;if(raw.corner)return raw;
  const frame=stickerFrame(stage,raw),safe=safeLanding(frame,stage,textObstacles(root));
  if(safe.width<frame.width)return{x:1,y:0,corner:true};
  return {...raw,...stickerPoint(stage,safe.x+safe.width/2,safe.y+safe.height/2)};
}

// Capture the pointer on the stable live surface before removing its picker.
// Ordinary scrolling before the hold threshold cancels pickup and stays native.
export class StickerDrag {
  constructor(bridge) {
    Object.assign(this,bridge);this.serial=0;this.ignoreClickUntil=0;
    document.addEventListener('pointerdown',e=>this.down(e),true);
    document.addEventListener('pointermove',e=>this.move(e),{capture:true,passive:false});
    document.addEventListener('pointerup',e=>this.up(e),true);
    document.addEventListener('pointercancel',()=>this.cancel(true),true);
    document.addEventListener('touchmove',e=>{if(this.active)e.preventDefault();},{capture:true,passive:false});
    document.addEventListener('focusin',e=>{if(this.active&&e.target.id==='draft-input'){e.target.blur();document.querySelector('#live-surface')?.classList.remove('is-editing');}},true);
    document.addEventListener('click',e=>{if(Date.now()<this.ignoreClickUntil&&e.detail!==0&&e.target.closest('[data-chat=sticker-preview],.chat-sticker-preview,#peer-panel')){e.preventDefault();e.stopImmediatePropagation();}},true);
    document.addEventListener('contextmenu',e=>{if(e.target.closest('[data-drag-sticker],[data-chat=sticker-preview]'))e.preventDefault();},true);
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&this.active){e.preventDefault();e.stopImmediatePropagation();this.cancel(true);}},true);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.cancel(false);});
    window.addEventListener('pagehide',()=>this.cancel(false));
  }
  down(event) {
    if(this.active&&event.pointerId!==this.active.pointerId)return this.cancel(true);
    if(event.button!==0||!event.isPrimary||this.active)return;
    const source=event.target.closest('[data-drag-sticker],[data-chat=sticker-preview],[data-chat=use-expression][data-sticker],[data-return-sticker]');
    const id=source?.dataset.returnSticker||source?.dataset.dragSticker||source?.dataset.sticker;if(!stickerOf(id))return;
    this.cancel(false);const serial=++this.serial;
    this.pending={id,sourceId:source.dataset.sourceId||'',pointerId:event.pointerId,x:event.clientX,y:event.clientY,current:this.current(),scroller:source.closest('#chat-picker-results,.chat-modal-body'),touch:event.pointerType==='touch',time:event.timeStamp};
    this.hold=setTimeout(()=>{if(serial===this.serial)this.pickup();},380);
  }
  pickup() {
    const pending=this.pending;if(!pending||!pending.current())return this.cancel(false);if(!this.allowed())return;
    this.active=pending;this.pending=null;this.onPickup?.(pending.sourceId);this.returnPanel=this.picker();
    this.surface=document.querySelector('#live-surface');if(!this.surface)return this.cancel(false);
    this.closeOverlay();const input=document.querySelector('#draft-input');this.dragInput=input;input?.blur();if(input){this.inputReadOnly=input.readOnly;input.readOnly=true;}this.surface.classList.remove('is-editing');
    try{this.surface.setPointerCapture(pending.pointerId);}catch{return this.cancel(false);}
    this.surface.classList.add('is-dragging-sticker');this.hidePicker();this.haptic?.();
    this.ghost=document.createElement('img');this.ghost.className='quote-drag-ghost';this.ghost.src=stickerAsset(pending.id);this.ghost.alt='';this.ghost.draggable=false;document.body.append(this.ghost);this.ghost.animate([{transform:'scale(1.08,.82)'},{transform:'scale(.92,1.12)'},{transform:'scale(1)'}],{duration:220});
    this.trace=[];this.traceTime=performance.now();
    if(stickerOf(pending.id).pack==='jelly'){
      this.trailCanvas=document.createElement('canvas');this.trailCanvas.className='quote-gesture-trail';this.trailCanvas.width=innerWidth;this.trailCanvas.height=innerHeight;document.body.append(this.trailCanvas);
      const draw=()=>{if(!this.active||!this.trailCanvas)return;const ctx=this.trailCanvas.getContext('2d');ctx.clearRect(0,0,innerWidth,innerHeight);paintTrail(ctx,this.trace,1,Math.max(0,1-(performance.now()-this.traceTime)/650));this.trailFrame=requestAnimationFrame(draw);};draw();
    }
    const peer=document.querySelector('#peer-panel');
    this.hint=document.createElement('span');this.hint.className='quote-drop-hint';this.hint.setAttribute('role','status');peer.append(this.hint);
    this.position(pending.x,pending.y);
  }
  move(event) {
    if(this.scrolling&&event.pointerId===this.scrolling.pointerId){this.scrollMove(event);return;}
    if(this.pending&&event.pointerId===this.pending.pointerId){
      if(Math.hypot(event.clientX-this.pending.x,event.clientY-this.pending.y)>9){
        const pending=this.pending;this.cancel(false);
        if(pending.touch&&pending.scroller){this.scrolling={pointerId:pending.pointerId,scroller:pending.scroller,y:pending.y,time:pending.time,velocity:0};this.scrollMove(event);}
        this.ignoreClickUntil=Date.now()+450;
      }return;
    }
    if(!this.active||event.pointerId!==this.active.pointerId)return;
    event.preventDefault();this.position(event.clientX,event.clientY);
  }
  scrollMove(event) {
    event.preventDefault();const state=this.scrolling,delta=state.y-event.clientY;
    state.scroller.scrollTop+=delta;state.velocity=delta/Math.max(8,event.timeStamp-state.time);state.y=event.clientY;state.time=event.timeStamp;
  }
  coast(state) {
    let velocity=Math.max(-2,Math.min(2,state.velocity)),previous=performance.now();
    const frame=now=>{if(!state.scroller.isConnected||Math.abs(velocity)<.02)return;const elapsed=Math.min(32,now-previous),before=state.scroller.scrollTop;state.scroller.scrollTop+=velocity*elapsed;velocity*=Math.pow(.9,elapsed/16);previous=now;if(state.scroller.scrollTop!==before)this.momentum=requestAnimationFrame(frame);};
    this.momentum=requestAnimationFrame(frame);
  }
  position(x,y) {
    const peer=document.querySelector('#peer-panel');if(!peer||!this.active?.current())return this.cancel(false);
    this.ghost.style.left=`${x-48}px`;this.ghost.style.top=`${y-48}px`;
    const last=this.trace.at(-1);if(!last||Math.hypot(x-last.x,y-last.y)>2){this.trace.push({x,y});if(this.trace.length>256)this.trace=resampleTrail(this.trace,128);this.traceTime=performance.now();}
    this.point=null;let target=peer;
    for(const root of [peer,document.querySelector('#self-panel')]){const point=root&&(!this.active.sourceId||root.id==='peer-panel')&&stickerPoint(stickerStage(root),x,y);root?.classList.toggle('is-drop-valid',!!point);if(point){this.point={...point,target:root.id==='self-panel'?'sender':'recipient'};target=root;}}
    if(this.point){const frame=stickerFrame(stickerStage(target),this.point);this.hint.style.left=(frame.x+frame.width/2-22-target.getBoundingClientRect().x)+'px';this.hint.style.top=(frame.y+frame.height/2-22-target.getBoundingClientRect().y)+'px';this.ghost.style.left=(frame.x+frame.width/2-48)+'px';this.ghost.style.top=(frame.y+frame.height/2-48)+'px';}
    target.append(this.hint);this.hint.textContent=this.point?'松手发送到这里':'拖进任一聊天区域 · 移出取消';
  }
  up(event) {
    if(this.scrolling&&event.pointerId===this.scrolling.pointerId){const state=this.scrolling;this.scrolling=null;this.ignoreClickUntil=Date.now()+450;this.coast(state);return;}
    if(this.pending){this.cancel(false);return;}
    if(!this.active||event.pointerId!==this.active.pointerId)return;
    this.position(event.clientX,event.clientY);if(!this.active)return;
    const {id,current,sourceId}=this.active,point=this.point,valid=point&&current()&&this.allowed();
    if(valid&&stickerOf(id).pack==='jelly'){const bounds=this.surface.getBoundingClientRect();point.trail=resampleTrail(this.trace.map(p=>({x:clamp((p.x-bounds.x)/bounds.width,0,1),y:clamp((p.y-bounds.y)/bounds.height,0,1)})));if(point.trail.length<2)point.trail=[point.trail[0],point.trail[0]];}
    this.ignoreClickUntil=Date.now()+450;this.cancel(!valid);
    if(valid)this.send(id,point,sourceId);
  }
  cancel(restore) {
    clearTimeout(this.hold);cancelAnimationFrame(this.momentum);this.scrolling=null;++this.serial;this.pending=null;
    const active=this.active,panel=this.returnPanel;this.active=null;this.point=null;
    if(active){this.ignoreClickUntil=Date.now()+450;try{this.surface?.releasePointerCapture(active.pointerId);}catch{}}
    if(active){if(this.dragInput){this.dragInput.blur();this.dragInput.readOnly=!!this.inputReadOnly;}this.dragInput=null;this.inputReadOnly=false;this.surface?.classList.remove('is-editing');}
    cancelAnimationFrame(this.trailFrame);this.trailCanvas?.remove();this.trailCanvas=null;this.trace=[];
    this.ghost?.remove();this.hint?.remove();this.ghost=this.hint=null;
    this.surface?.classList.remove('is-dragging-sticker');document.querySelectorAll('#peer-panel,#self-panel').forEach(root=>root.classList.remove('is-drop-target','is-drop-valid'));
    if(active)this.finishPicker();
    if(restore&&active?.current()&&!document.hidden)this.restorePicker(panel);
  }
}
