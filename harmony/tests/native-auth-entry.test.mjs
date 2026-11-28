import test from 'node:test';
import assert from 'node:assert/strict';
import { nativeClient } from './native-runtime.mjs';
import { createApp } from '../../server/app.mjs';

async function fixture(t) {
  const app = await createApp({dbPath:':memory:'});
  const {port} = await app.listen(0,'127.0.0.1');
  const runtime = nativeClient();
  t.after(async()=>{runtime.faults.release?.();runtime.chat.dispose();runtime.social.dispose();await app.close();});
  await runtime.chat.initialize();await runtime.chat.saveServer(`http://127.0.0.1:${port}`);
  return runtime.chat;
}
test('native accepted handoff runs only after valid authentication and failed login keeps an actionable error',{timeout:10000},async t=>{
  const chat=await fixture(t);let calls=0;
  await chat.authenticate('entry_native','password123','纸笺',true,async allowed=>{
    calls++;assert.equal(allowed,true);assert.equal(chat.user,null);
  });
  assert.equal(calls,1);assert.equal(chat.user.username,'entry_native');await chat.logout();
  await chat.action(async()=>{await chat.authenticate('entry_native','wrongpass123','',false,async()=>{calls++;});});
  assert.equal(calls,1);assert.equal(chat.user,null);assert.ok(chat.error);assert.equal(chat.busy,false);
});
test('native logout during accepted handoff prevents a late authenticated session',{timeout:10000},async t=>{
  const chat=await fixture(t);let enter,release;
  const entered=new Promise(resolve=>{enter=resolve;}),gate=new Promise(resolve=>{release=resolve;});
  t.after(()=>release());
  const task=chat.authenticate('entry_cancel','password123','取消',true,async()=>{enter();await gate;});
  await entered;await chat.logout();release();await task;
  assert.equal(chat.user,null);assert.equal(chat.api.token,'');assert.equal(chat.connected,false);
});
test('native reduced motion disables travel in the accepted handoff',{timeout:10000},async t=>{
  const chat=await fixture(t);chat.reducedMotion=true;
  await chat.authenticate('entry_reduced','password123','静态',true,async allowed=>{assert.equal(allowed,false);});
  assert.equal(chat.user.username,'entry_reduced');
});
