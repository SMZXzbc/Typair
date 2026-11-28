export function swipeDirection({dx,dy,startX,width,duration=0,fingers=1,blocked=false}) {
  if(blocked||fingers!==1||startX<24||startX>width-24||duration>600||Math.abs(dx)<72||Math.abs(dy)>38||Math.abs(dx)<Math.abs(dy)*1.7)return '';
  return dx<0?'left':'right';
}
export function chatSwipeAction(view,direction) {
  if(view==='live')return direction==='left'?'history':direction==='right'?'leave':'';
  return view==='history'&&direction==='right'?'live':'';
}
export class ChatNavigation {
  constructor({root,state,blocked,navigate}) {
    this.root=root;this.state=state;this.blocked=blocked;this.navigate=navigate;this.start=null;this.blockClick=false;
    root.addEventListener('pointerdown',event=>{
      this.blockClick=false;
      if(!event.isPrimary){this.start=null;return;}
      if(event.pointerType!=='touch'||!['live','history'].includes(state.view)||event.target.closest('button,input,textarea,select,a,img,audio,video,[contenteditable],.chat-picker,.chat-modal,.media-viewer,.chat-image-message,.chat-sticker-message')||blocked())return;
      if(!event.isPrimary){this.start=null;return;}const bounds=root.getBoundingClientRect();
      this.start={id:event.pointerId,x:event.clientX,y:event.clientY,startX:event.clientX-bounds.left,width:bounds.width,time:performance.now(),view:state.view,conversation:state.active?.id,target:event.target,active:false};
    });
    root.addEventListener('pointermove',event=>{
      const start=this.start;if(!start||start.id!==event.pointerId)return;
      const dx=event.clientX-start.x,dy=event.clientY-start.y;
      if(!start.active&&Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)){this.start=null;return;}
      if(Math.abs(dx)>18&&Math.abs(dx)>Math.abs(dy)*1.7){start.active=true;start.target.setPointerCapture?.(event.pointerId);event.preventDefault();}
    });
    root.addEventListener('pointerup',event=>{
      const start=this.start;this.start=null;if(!start||start.id!==event.pointerId||start.view!==state.view||start.conversation!==state.active?.id)return;
      const direction=swipeDirection({dx:event.clientX-start.x,dy:event.clientY-start.y,startX:start.startX,width:start.width,duration:performance.now()-start.time,blocked:blocked()||!getSelection()?.isCollapsed});
      if(direction){this.blockClick=true;setTimeout(()=>{this.blockClick=false;},350);this.navigate(direction);}
    });
    root.addEventListener('pointercancel',()=>{this.start=null;});
    root.addEventListener('click',event=>{if(this.blockClick){event.preventDefault();event.stopImmediatePropagation();}},true);
  }
}
