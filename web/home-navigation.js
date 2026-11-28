import {swipeDirection} from './chat-navigation.js';

export function homeSwipeTarget(direction,tab,row=false,rowOpen=false) {
  if(!direction||rowOpen)return '';
  if(tab==='chats')return direction==='right'?'profile':direction==='left'&&!row?'friends':'';
  return tab==='friends'&&direction==='right'?'chats':'';
}

export class HomeNavigation {
  constructor({root,state,swipes,blocked,navigate}) {
    let start=null,blockClick=false;
    root.addEventListener('pointerdown',event=>{
      blockClick=false;
      if(!event.isPrimary){start=null;return;}
      if(event.pointerType!=='touch'||state.view!=='home'||blocked()||event.target.closest('input,textarea,select,a,.conversation-actions,.tabbar,[role="dialog"],[role="menu"],button:not(.conversation)'))return;
      const bounds=root.getBoundingClientRect();
      start={id:event.pointerId,x:event.clientX,y:event.clientY,startX:event.clientX-bounds.left,width:bounds.width,time:performance.now(),tab:state.tab,row:!!event.target.closest('.conversation-shell'),rowOpen:!!swipes.openId};
    });
    root.addEventListener('pointermove',event=>{
      if(!start||start.id!==event.pointerId)return;
      const dx=event.clientX-start.x,dy=event.clientY-start.y;
      if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)){start=null;return;}
      const target=homeSwipeTarget(dx<0?'left':'right',start.tab,start.row,start.rowOpen);
      if(target&&Math.abs(dx)>18&&Math.abs(dx)>Math.abs(dy)*1.7){root.setPointerCapture(event.pointerId);event.preventDefault();}
    });
    root.addEventListener('pointerup',event=>{
      const gesture=start;start=null;
      if(!gesture||gesture.id!==event.pointerId||state.view!=='home'||state.tab!==gesture.tab)return;
      const direction=swipeDirection({dx:event.clientX-gesture.x,dy:event.clientY-gesture.y,startX:gesture.startX,width:gesture.width,duration:performance.now()-gesture.time,blocked:blocked()||!!swipes.drag?.active});
      const target=homeSwipeTarget(direction,gesture.tab,gesture.row,gesture.rowOpen);
      if(!target)return;
      blockClick=true;setTimeout(()=>{blockClick=false;},350);swipes.close();navigate(target);
    });
    root.addEventListener('pointercancel',()=>{start=null;});
    root.addEventListener('click',event=>{if(blockClick){event.preventDefault();event.stopImmediatePropagation();}},true);
  }
}
