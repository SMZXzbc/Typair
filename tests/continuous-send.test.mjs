import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { samePageFixture, delay } from './same-page-fixture.mjs';
import { preservesSharedDraft, nextDraft } from '../web/continuous-send.js';

test('a delayed formal commit fences its submitted revision and preserves the newer shared sentence',async t=>{
  const f=await samePageFixture(t),{api,a,b,conversation,origin}=f;
  await f.stream(a,'writer-one');const peer=await f.stream(b,'reader-one');
  await f.presence(a,'writer-one');await f.presence(b,'reader-one');
  await api('/conversations/'+conversation.id+'/draft',a,{clientId:'writer-one',revision:1,text:'上一句'});
  const body=JSON.stringify({text:'上一句',clientMessageId:'submitted-a',clientId:'writer-one',draftRevision:2});
  let responseResolve;
  const response=new Promise((resolve,reject)=>{responseResolve=resolve;
    const request=http.request(origin+'/api/conversations/'+conversation.id+'/messages',{method:'POST',headers:{Authorization:'Bearer '+a.token,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},r=>{let text='';r.on('data',v=>text+=v);r.on('end',()=>resolve(JSON.parse(text).data));});
    request.on('error',reject);request.write(body.slice(0,-1));t.after(()=>request.destroy());responseResolve=request;
  });
  await delay(30);
  const newer={clientId:'writer-one',revision:3,text:'新草稿\n第二行\n第三行\n👩🏽‍💻'};
  await api('/conversations/'+conversation.id+'/draft',a,newer);
  await peer.wait('draft.changed',d=>d.revision===3);
  responseResolve.end(body.slice(-1));const message=await response;
  assert.deepEqual(message.draftFence,{clientId:'writer-one',revision:2});
  const event=await peer.wait('message.created',d=>d.message.clientMessageId==='submitted-a');
  assert.equal(preservesSharedDraft(event.message,newer),true);
  const offset=peer.events.length;
  await f.presence(b,'reader-one','live',Date.now()+1000);
  // Resharing from the server must still contain B after A has committed.
  assert.equal((await peer.wait('draft.changed',d=>d.revision===3,offset)).text,newer.text);
  await api('/conversations/'+conversation.id+'/draft',a,{...newer,revision:4});
  assert.equal((await peer.wait('draft.changed',d=>d.revision===4,offset)).text,newer.text);
  const duplicate=await api('/conversations/'+conversation.id+'/messages',a,{text:'上一句',clientMessageId:'submitted-a',clientId:'writer-one',draftRevision:2});
  assert.equal(duplicate.id,message.id);
  assert.equal(f.app.db.prepare('SELECT count(*) n FROM messages').get().n,1);
});

test('a new editor preserves sharing but never carries submitted marks, reply, media or IME into the next sentence',()=>{
  const old={text:'第一句',revision:8,private:true,textMarks:[{start:0,end:1,kind:'circle'}],attachments:[{id:'photo'}],reply:{id:'reply'},reference:{id:'topic'},stickerId:'jelly-hug',compositionBase:{text:'拼音'}};
  const next=nextDraft(old);assert.equal(next.text,'');assert.equal(next.private,true);assert.equal(next.revision,8);assert.equal(next.awaitingInput,true);assert.deepEqual(next.attachments,[]);assert.deepEqual(next.textMarks,[]);assert.equal(next.reply,null);assert.equal(next.compositionBase,undefined);
  assert.equal(preservesSharedDraft({draftFence:{clientId:'a',revision:8}},{clientId:'a',revision:9}),true);
  assert.equal(preservesSharedDraft({draftFence:{clientId:'a',revision:8}},{clientId:'a',revision:8}),false);
  assert.equal(preservesSharedDraft({draftFence:{clientId:'a',revision:8}},{clientId:'other',revision:1}),true);
});
