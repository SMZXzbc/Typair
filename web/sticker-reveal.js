import { stickerAsset, stickerLabel, stickerOf } from './chat-catalog.js';
import { stickerStage, stickerFrame, safeStickerPoint } from './sticker-drag.js';
import {resampleTrail,sampleTrail,paintTrail} from './sticker-flight.js';
import {flightDuration,pathsMeet} from './sticker-play.js';
export const REVEAL_TIMING=Object.freeze({appear:650,ring:400,hold:1050,fade:350,total:2050});
// One moment per half of the paper; only its visible body is touchable.
export class StickerReveal {
  constructor({motion,escape,onInteract=()=>{},haptic=()=>{}}){Object.assign(this,{motion,escape,onInteract,haptic});this.slots=new Map();this.seen=new Set();this.motionObserver=new MutationObserver(()=>{if(document.body.dataset.motion==='off')this.clear();});this.motionObserver.observe(document.body,{attributes:true,attributeFilter:['data-motion']});window.addEventListener('resize',()=>this.clear());}
  show({root,stickerId,source,eventId,point=null,fromOwn=true,sourceId='',sender='',isReturn=false}){
    if(!root?.isConnected||!stickerOf(stickerId)||document.hidden)return;
    if(eventId&&this.seen.has(eventId))return;
    if(eventId){this.seen.add(eventId);if(this.seen.size>256)this.seen.delete(this.seen.values().next().value);}
    const old=this.slots.get(root);
    if(!point&&old&&old.id===stickerId&&old.fromOwn===fromOwn&&performance.now()-old.started<350){old.count++;old.node.querySelector('b').textContent='×'+old.count;return;}
    this.remove(root);
    const stage=stickerStage(root),chosenPlacement=!!point;point=point||safeStickerPoint(root,stage.x+stage.width*.6,stage.y+stage.height*.65)||{x:.7,y:.6};
    const node=document.createElement('div');node.className='quote-reveal is-placed';node.setAttribute('role','status');node.innerHTML='<span class="quote-reveal-label"></span><i class="quote-soft-halo" aria-hidden="true"></i><img alt=""><b class="quote-reveal-count"></b>';
    const image=node.querySelector('img');image.src=stickerAsset(stickerId);root.append(node);
    const frame=stickerFrame(stage,point),bounds=root.getBoundingClientRect();node.classList.toggle('is-compact',frame.width<100);node.style.left=(frame.x-bounds.x)+'px';node.style.top=(frame.y-bounds.y)+'px';
    const slot={root,id:stickerId,node,image,point,chosenPlacement,fromOwn,sourceId,eventId,sender,count:1,animations:[],timers:[],started:performance.now(),geometry:bounds.width+','+bounds.height,incoming:!fromOwn&&!isReturn&&root.id==='self-panel',landed:false,caught:false};this.slots.set(root,slot);
    slot.label=node.querySelector('.quote-reveal-label');slot.label.textContent=isReturn?source+'回给你':source+'送来'+stickerLabel(stickerId);
    const reduced=!this.motion.sync(),jelly=stickerOf(stickerId).pack==='jelly',duration=reduced?140:jelly?flightDuration(stickerId):650;
    slot.total=reduced?1300:duration+1050+350;
    const animate=(el,frames,options)=>{const a=el.animate(frames,{fill:'both',...options});slot.animations.push(a);return a;};
    if(jelly&&!reduced)this.fly(root,slot,fromOwn,duration);
    animate(image,[{opacity:0,filter:jelly||reduced?'none':'blur(6px)',offset:0},{opacity:0,offset:Math.max(0,(duration-20)/slot.total)},{opacity:1,filter:'none',offset:duration/slot.total},{opacity:1,offset:(slot.total-350)/slot.total},{opacity:0,offset:1}],{duration:slot.total});
    animate(slot.label,[{opacity:0},{opacity:1,offset:Math.min(.6,(duration+100)/slot.total)},{opacity:1,offset:.83},{opacity:0}],{duration:slot.total});
    slot.timers.push(setTimeout(()=>{if(this.slots.get(root)!==slot)return;slot.landed=true;if(!reduced&&jelly)animate(image,[{transform:'scale(1.1,.88)'},{transform:'scale(.96,1.05)'},{transform:'scale(1)'}],{duration:240});if(slot.incoming&&slot.sourceId)this.onInteract('arrive',slot);this.enableBody(slot);},duration));
    slot.timer=setTimeout(()=>this.remove(root),slot.total);
    slot.resizeObserver=new ResizeObserver(()=>{const r=root.getBoundingClientRect();if(r.width+','+r.height!==slot.geometry)this.remove(root);});slot.resizeObserver.observe(root);
  }
  enableBody(slot){if(!slot.incoming||!slot.sourceId||!slot.landed)return;const image=slot.image;image.dataset.returnSticker=slot.id;image.dataset.sourceId=slot.sourceId;image.style.pointerEvents='auto';image.setAttribute('role','button');image.tabIndex=0;image.alt='接住'+stickerLabel(slot.id)+'，长按可回送';image.onclick=()=>{if(!slot.busy&&!slot.caught){this.haptic();this.onInteract(slot.retryAction||'catch',slot,slot.retryPlacement);}};image.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();image.click();}};}
  hold(sourceId){for(const slot of this.slots.values())if(slot.sourceId===sourceId){clearTimeout(slot.timer);slot.timer=setTimeout(()=>this.remove(slot.root),15000);slot.animations.forEach(a=>{if(a.effect?.target===slot.image||a.effect?.target===slot.label)a.pause();});}}
  retry(slot){if(!slot.node?.isConnected)return;clearTimeout(slot.timer);slot.animations.forEach(a=>{if(a.effect?.target===slot.image||a.effect?.target===slot.label)a.cancel();});slot.image.style.opacity='1';slot.image.style.filter='none';slot.label.style.opacity='1';slot.timer=setTimeout(()=>this.remove(slot.root),4500);}
  acknowledge(message){for(const slot of this.slots.values())if(slot.eventId==='local:'+message.clientMessageId){slot.sourceId=message.id;}}
  feedback(messageId,action){for(const slot of this.slots.values())if(slot.sourceId===messageId){slot.confirmed||=new Set();slot.confirmed.add(action);if(slot.retryAction===action)slot.retryAction='';if(action!=='arrive'){clearTimeout(slot.timer);slot.timer=setTimeout(()=>this.remove(slot.root),1000);}if(action==='arrive'&&slot.caught)continue;slot.label.textContent=action==='return'?'回给你了':action==='catch'?'已接住':'已到达';if(action==='catch'){slot.caught=true;if(this.motion.sync())slot.animations.push(slot.image.animate([{transform:'scale(1)'},{transform:'scale(.91,1.08) rotate(-5deg)'},{transform:'scale(1)'}],{duration:260}));}}}
  fly(root,slot,fromOwn,duration){
    const surface=document.querySelector('#live-surface');if(!surface)return;
    const scene=surface.getBoundingClientRect(),r=slot.image.getBoundingClientRect(),end={x:r.x-scene.x+r.width/2,y:r.y-scene.y+r.height/2};
    let points=(slot.point?.trail||[]).map(p=>({x:p.x*scene.width,y:(fromOwn?p.y:1-p.y)*scene.height}));
    if(points.length<2){const origin=document.querySelector(fromOwn?'#self-panel':'#peer-panel').getBoundingClientRect(),start={x:origin.x-scene.x+origin.width*.3,y:origin.y-scene.y+origin.height*.65};points=Array.from({length:32},(_,i)=>{const t=i/31;return{x:start.x+(end.x-start.x)*t+Math.sin(Math.PI*t)*45,y:start.y+(end.y-start.y)*t};});}
    points=resampleTrail([...points,end],64);const flight=document.createElement('div');flight.className='quote-flight';flight.setAttribute('aria-hidden','true');flight.innerHTML='<canvas></canvas><img alt="">';surface.append(flight);slot.flight=flight;
    const canvas=flight.querySelector('canvas');canvas.width=scene.width;canvas.height=scene.height;const ctx=canvas.getContext('2d'),ghost=flight.querySelector('img');ghost.src=slot.image.src;ghost.style.width=r.width+'px';ghost.style.height=r.height+'px';
    slot.path={points,start:performance.now(),duration,sender:slot.sender,sticker:slot.id};slot.ghost=ghost;
    const frames=Array.from({length:65},(_,i)=>{const t=i/64,p=sampleTrail(points,t),q=sampleTrail(points,Math.min(1,t+.02)),angle=Math.max(-12,Math.min(12,(q.x-p.x)*.25));return{transform:`translate3d(${p.x-r.width/2}px,${p.y-r.height/2}px,0) scale(${.84+.16*t}) rotate(${angle}deg)`,offset:t};});
    const animation=ghost.animate(frames,{duration,fill:'forwards',easing:'linear'});slot.animations.push(animation);
    const start=performance.now(),draw=now=>{if(!flight.isConnected)return;const t=(now-start)/duration;ctx.clearRect(0,0,canvas.width,canvas.height);paintTrail(ctx,points,Math.min(1,t),Math.max(0,1-Math.max(0,t-1)*duration/260));
      for(const other of this.slots.values())if(other!==slot&&other.path&&!slot.collided&&!other.collided&&pathsMeet(slot.path,other.path)){const a=sampleTrail(points,Math.min(1,t)),b=sampleTrail(other.path.points,Math.min(1,(now-other.path.start)/other.path.duration));if(Math.hypot(a.x-b.x,a.y-b.y)<48&&t<1&&now<other.path.start+other.path.duration){slot.collided=other.collided=true;for(const item of [slot,other])item.animations.push(item.ghost.animate([{scale:'1'},{scale:'1.15 .86',rotate:'-6deg'},{scale:'1',rotate:'0deg'}],{duration:230}));const spark=document.createElement('i');spark.className='quote-meet-spark';spark.textContent='♡';spark.style.left=((a.x+b.x)/2)+'px';spark.style.top=((a.y+b.y)/2)+'px';flight.append(spark);spark.animate([{opacity:0,translate:'0 5px'},{opacity:.8,offset:.3},{opacity:0,translate:'0 -18px'}],{duration:420,fill:'forwards'});}}
      if(t<1+260/duration)slot.frame=requestAnimationFrame(draw);};slot.frame=requestAnimationFrame(draw);
    animation.finished.then(()=>ghost.remove()).catch(()=>{});slot.timers.push(setTimeout(()=>{cancelAnimationFrame(slot.frame);flight.remove();},duration+270));
  }
  remove(root){const slot=this.slots.get(root);if(!slot)return;clearTimeout(slot.timer);slot.timers.forEach(clearTimeout);cancelAnimationFrame(slot.frame);slot.resizeObserver?.disconnect();slot.animations.forEach(a=>a.cancel());slot.flight?.remove();slot.node.remove();this.slots.delete(root);}
  layout(){for(const[root,slot]of this.slots){if(!root.isConnected){this.remove(root);continue;}if(slot.chosenPlacement)continue;const input=root.querySelector('textarea'),text=input?input.value+'|'+input.scrollTop:root.querySelector('#peer-text')?.textContent||'',signature=text+'|'+root.clientWidth;if(slot.textSignature===signature)continue;slot.textSignature=signature;if(slot.point.corner)continue;const safe=safeStickerPoint(root,0,0,slot.point);if(safe&&(safe.corner||Math.abs(safe.x-slot.point.x)>.04||Math.abs(safe.y-slot.point.y)>.04))this.remove(root);}}
  clear(){for(const root of this.slots.keys())this.remove(root);}
}
export function revealRegion(root){const stage=stickerStage(root),point=safeStickerPoint(root,stage.x+stage.width*.6,stage.y+stage.height*.65);if(!point||point.corner)return null;const r=stickerFrame(stage,point),b=root.getBoundingClientRect();return{x:r.x-b.x,y:r.y-b.y};}
