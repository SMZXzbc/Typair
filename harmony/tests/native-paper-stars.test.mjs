import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeClient} from './native-runtime.mjs';

test('native hold fires once after 550ms and cancels on movement or release',()=>{
  const f=nativeClient(),{PaperHold}=f.loadSource('model/PaperStars'),hold=new PaperHold();
  hold.begin(100,160,{x:.25,y:.7},1000);assert.equal(hold.fire(1549),null);assert.deepEqual(JSON.parse(JSON.stringify(hold.fire(1550))),{x:.25,y:.7});assert.equal(hold.fire(2000),null);
  hold.begin(100,160,{x:.25,y:.7},1000);hold.move(100,171);assert.equal(hold.fire(2000),null);
  hold.begin(100,160,{x:.25,y:.7},1000);hold.cancel();assert.equal(hold.fire(2000),null);
  hold.begin(100,160,{x:NaN,y:.7},1000);assert.equal(hold.active,false);f.chat.dispose();f.social.dispose();
});

test('native blank-space recognition excludes text/media, headers, footers and outside points',()=>{
  const f=nativeClient(),{blankPaperPoint}=f.loadSource('model/PaperStars'),panel={x:20,y:100,width:320,height:300},content={x:38,y:150,width:284,height:64};
  for(const [x,y]of [[100,120],[100,180],[100,220],[100,390],[10,300],[350,300]])assert.equal(blankPaperPoint(x,y,panel,content),null);
  const point=blankPaperPoint(180,300,panel,content);assert.equal(point.x,.5);assert.equal(point.y,2/3);
  assert.equal(blankPaperPoint(180,300,panel,{...content,height:500}),null);f.chat.dispose();f.social.dispose();
});

test('native star paths stay inside the same paper even at extreme normalized coordinates',()=>{
  const f=nativeClient(),{paperStars}=f.loadSource('model/PaperStars');
  for(const point of [{x:0,y:0},{x:1,y:1},{x:.23,y:.71}])for(const [width,height]of [[320,300],[100,85]]){
    const stars=paperStars(point,width,height,7);assert.equal(stars.length,6);
    for(const star of stars){assert.ok(star.x+star.dx>=9&&star.x+star.dx<=width-9);assert.ok(star.y+star.dy>=13);assert.ok(star.size>=10&&star.size<=22);}
  }
  f.chat.dispose();f.social.dispose();
});

test('native star brightness has a visible middle phase and fades completely',()=>{
  const f=nativeClient(),{paperStarOpacity}=f.loadSource('model/PaperStars');
  assert.equal(paperStarOpacity(0),0);assert.equal(paperStarOpacity(1),0);
  for(const progress of [.18,.3,.5,.65])assert.ok(paperStarOpacity(progress)>=.9);
  assert.ok(paperStarOpacity(.9)<paperStarOpacity(.7));f.chat.dispose();f.social.dispose();
});

test('native live stars tolerate clock skew, keep simultaneous bursts separate, and clear on exit',()=>{
  const f=nativeClient(),store=f.chat.samePage;
  for(const [index,offset]of[-60000,60000,0].entries()){
    store.receive({conversationId:'paper',eventId:'clock-'+index,userId:'peer',createdAt:new Date(Date.now()+offset).toISOString(),point:{x:.2+index*.1,y:.7}},'paper',true);
  }
  assert.equal(store.knockBursts.length,3);assert.equal(new Set(store.knockBursts.map(b=>b.serial)).size,3);
  assert.deepEqual(Array.from(store.knockBursts,b=>b.point.x),[.2,.30000000000000004,.4]);
  store.receive({conversationId:'paper',eventId:'bad-date',createdAt:'invalid'},'paper',true);assert.equal(store.knockBursts.length,3);
  store.receive({conversationId:'paper',eventId:'clock-0'},'paper',true);assert.equal(store.knockBursts.length,3);
  store.receive({conversationId:'paper',eventId:'elsewhere'},'other',true);assert.equal(store.knockBursts.length,3);
  f.chat.page='live';f.chat.navigate('history');assert.equal(store.knockBursts.length,0);
  store.receive({conversationId:'paper',eventId:'new'},'paper',true);f.chat.setForeground(false);assert.equal(store.knockBursts.length,0);
  store.reset();f.chat.dispose();f.social.dispose();
});
