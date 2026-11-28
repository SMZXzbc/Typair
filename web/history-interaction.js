// Touch long-press, desktop context menu and keyboard share one non-layout overlay.
export class HistoryInteraction {
 constructor({root,allowed,open}){
  this.root=root;this.allowed=allowed;this.open=open;this.timer=null;this.pointer=null;this.suppressUntil=0;
  const message=target=>target.closest?.('#history-surface .message');
  root.addEventListener('pointerdown',event=>{this.cancel();const node=message(event.target);if(!allowed()||!node||event.button!==0)return;this.pointer={id:event.pointerId,x:event.clientX,y:event.clientY,node};this.timer=setTimeout(()=>{if(this.pointer?.node===node&&node.isConnected&&allowed()){this.suppressUntil=Date.now()+700;this.suppressPointer=this.pointer.id;this.cancel();open(node.dataset.messageId);}},520);},{passive:true});
  root.addEventListener('pointermove',event=>{if(this.pointer&&(Math.hypot(event.clientX-this.pointer.x,event.clientY-this.pointer.y)>9||event.pointerId!==this.pointer.id))this.cancel();},{passive:true});
  for(const event of ['pointerup','pointercancel','scroll'])root.addEventListener(event,()=>this.cancel(),{capture:true,passive:true});
  root.addEventListener('contextmenu',event=>{const node=message(event.target);if(!node||!allowed())return;event.preventDefault();this.cancel();open(node.dataset.messageId);});
  // Opening the overlay makes the original app inert. Its release-click may be
  // retargeted to the backdrop, so intercept that same pointer at document level.
  document.addEventListener('click',event=>{if(Date.now()<this.suppressUntil&&(event.pointerId===this.suppressPointer||event.sourceCapabilities?.firesTouchEvents)){this.suppressUntil=0;event.preventDefault();event.stopImmediatePropagation();}},true);
  root.addEventListener('keydown',event=>{const node=message(event.target);if(node&&allowed()&&(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')){event.preventDefault();open(node.dataset.messageId);}});
 }
 cancel(){clearTimeout(this.timer);this.timer=null;this.pointer=null;}
}
