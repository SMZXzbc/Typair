import test from 'node:test';
import assert from 'node:assert/strict';
import {swipeDirection,chatSwipeAction} from '../web/chat-navigation.js';
import {homeSwipeTarget} from '../web/home-navigation.js';
import {nativeClient} from '../harmony/tests/native-runtime.mjs';
const base={dx:110,dy:4,startX:140,width:390,duration:240,fingers:1,blocked:false};
test('left opens history, right returns, and native/browser route semantics agree',()=>{
 const native=nativeClient().loadSource('model/ChatNavigation');
 for(const [view,direction,target] of [['live','left','history'],['live','right','leave'],['history','right','live'],['history','left',''],['home','left','']]){
  assert.equal(chatSwipeAction(view,direction),target);assert.equal(native.chatSwipeAction(view,direction),target);
 }
});
test('chat swipes require a deliberate horizontal stroke and reserve OS edges',()=>{
 assert.equal(swipeDirection(base),'right');assert.equal(swipeDirection({...base,dx:-100}),'left');
 for(const patch of [{dx:60},{dy:60},{startX:10},{startX:385},{duration:700},{fingers:2},{blocked:true}])assert.equal(swipeDirection({...base,...patch}),'');
});
test('home gestures prioritize row actions and return from contacts to messages',()=>{
 const native=nativeClient().loadSource('model/ChatNavigation');
 for(const [tab,arkTab] of [['chats','消息'],['friends','联系人']])for(const direction of ['','left','right'])for(const row of [false,true])for(const open of [false,true]){
  const target=native.homeSwipeTarget(direction,arkTab,row,open);
  assert.equal(target==='消息'?'chats':target==='联系人'?'friends':target,homeSwipeTarget(direction,tab,row,open));
 }
 assert.equal(homeSwipeTarget('left','chats',true,false),'');
 assert.equal(homeSwipeTarget('right','chats',true,false),'profile');
 assert.equal(homeSwipeTarget('left','chats',false,false),'friends');
 assert.equal(homeSwipeTarget('right','chats',true,true),'');
 assert.equal(homeSwipeTarget('right','friends'),'chats');
});
test('native and browser use the same swipe boundaries',()=>{
 const native=nativeClient().loadSource('model/ChatNavigation');
 for(const dx of [-140,-72,-35,0,35,72,140])for(const dy of [0,22,50])assert.equal(native.swipeDirection({...base,dx,dy}),swipeDirection({...base,dx,dy}));
});
