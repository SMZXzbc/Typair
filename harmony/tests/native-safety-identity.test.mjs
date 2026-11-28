import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../server/app.mjs';
import { nativeClient } from './native-runtime.mjs';
const password='test-password-2026';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check){for(let i=0;i<120;i++){if(check())return;await delay(20);}assert.fail('等待隔离测试请求超时');}
async function fixture(t,options={}){
  const app=await createApp({dbPath:':memory:',...options}),{port}=await app.listen(0,'127.0.0.1'),runtime=nativeClient();
  t.after(async()=>{runtime.faults.release?.();runtime.chat.dispose();runtime.social.dispose();await app.close();});
  runtime.chat.baseURL=`http://127.0.0.1:${port}`;await runtime.chat.initialize();
  await runtime.chat.authenticate('native_safety',password,'纸笺',true);
  return {app,...runtime};
}
test('native unconfigured mandatory identity gate preserves account access without starting SSE or push',async t=>{
  const f=await fixture(t,{enforceIdentity:true,env:{}});assert.ok(f.chat.user);assert.equal(f.chat.accessReady,false);assert.equal(f.chat.identity.loaded,true);assert.equal(f.chat.identity.status.required,true);assert.equal(f.chat.identity.status.configured,false);assert.equal(f.chat.connected,false);assert.equal(f.chat.snapshotReady,false);
  let pushed=0;f.chat.cloudPush={async update(){pushed++;return '';}};await f.chat.syncCloudPush();assert.equal(pushed,0);
  await f.chat.identity.send('13800000001',true);assert.match(f.chat.identity.error,/尚未开通/);assert.equal(f.chat.identity.challengeId,'');
  await f.chat.safety.appeal('无法开通，请核查');assert.equal(f.chat.safety.error,'');assert.equal(f.chat.safety.appeals.length,1);
  const {AccountSecurityStore}=f.loadSource('model/AccountSecurityStore'),account=new AccountSecurityStore(f.chat);await account.load();assert.equal(account.data.username,'native_safety');
});
test('native SMS flow requires consent, clears secrets and resumes only after server verification',async t=>{
  let code='';const f=await fixture(t,{enforceIdentity:true,env:{},identityVerification:{pepper:'x'.repeat(40),sender:{async send(_phone,value){code=value;}}}});
  await f.chat.identity.send('13800000002',false);assert.match(f.chat.identity.error,/同意/);assert.equal(code,'');
  await f.chat.identity.send('13800000002',true);assert.equal(f.chat.identity.error,'');assert.ok(f.chat.identity.challengeId);assert.equal(f.chat.accessReady,false);
  await f.chat.identity.verify('000000');assert.equal(f.chat.accessReady,false);assert.equal(f.chat.identity.status.verified,false);
  await f.chat.identity.verify(code);assert.equal(f.chat.identity.error,'');assert.equal(f.chat.identity.status.verified,true);assert.equal(f.chat.identity.status.ageVerified,false);assert.equal(f.chat.identity.challengeId,'');assert.equal(f.chat.accessReady,true);
});
test('native reports and blocks reach the real service; room reports never send message evidence',async t=>{
  const f=await fixture(t);f.chat.api.stop();const peer=await f.chat.socialRequest('/auth/register',JSON.stringify({username:'native_safety_peer',password,nickname:'另一页'}));
  f.chat.safety.report(peer.user);await f.chat.safety.submitReport('harassment','持续骚扰','',false);assert.equal(f.chat.safety.error,'');assert.equal(f.chat.safety.reports.length,1);
  await f.chat.safety.block(peer.user.id,true);assert.equal(f.chat.safety.error,'');assert.equal(f.chat.safety.isBlocked(peer.user.id),true);await f.chat.safety.block(peer.user.id,false);assert.equal(f.chat.safety.isBlocked(peer.user.id),false);
  let captured=null;const original=f.chat.socialRequest.bind(f.chat);f.chat.socialRequest=async(path,body)=>{if(path==='/safety/reports'){captured=JSON.parse(body);return {report:{id:'test-case'}};}return original(path,body);};
  f.chat.safety.report(peer.user,'room-isolated',true,'should-never-leave-client');await f.chat.safety.submitReport('other','房间发生了问题','should-never-leave-client',true);assert.ok(captured);assert.equal(captured.messageId,undefined);assert.equal(captured.evidenceConsent,undefined);
});
test('a delayed bootstrap cannot repopulate private lists after the identity gate closes',async t=>{
  const f=await fixture(t);f.chat.api.stop();f.chat.friends=[{id:'local-cache',username:'cache',nickname:'旧缓存',avatar:'',animations:true}];
  f.faults.holdPath='/api/bootstrap';f.faults.holdMethod='GET';const pending=f.chat.refresh();await until(()=>f.faults.held);
  f.chat.api.onAccessRequired('IDENTITY_REQUIRED');assert.equal(f.chat.accessReady,false);assert.equal(f.chat.friends.length,0);f.faults.release();await pending;assert.equal(f.chat.friends.length,0);assert.equal(f.chat.conversations.length,0);assert.equal(f.chat.accessReady,false);
});
test('a delayed identity check cannot restore a previous account after logout and switching accounts',async t=>{
  const f=await fixture(t);f.chat.api.stop();f.faults.holdPath='/api/account/identity';f.faults.holdMethod='GET';const pending=f.chat.prepareAccountAccess();await until(()=>f.faults.held);
  await f.chat.logout(false);await f.chat.authenticate('native_safety_next',password,'新一页',true);const id=f.chat.user.id;f.faults.release();await pending;assert.equal(f.chat.user.id,id);assert.equal(f.chat.user.username,'native_safety_next');assert.equal(f.chat.accessReady,true);
});
test('a suspended native account can read case feedback, appeal and close the account',async t=>{
  const f=await fixture(t);f.chat.api.stop();f.app.safety.setAccount(f.chat.user.id,'suspended','测试限制','isolated-test');await f.chat.prepareAccountAccess();assert.equal(f.chat.accessReady,false);assert.equal(f.chat.safety.account.state,'suspended');
  await f.chat.safety.appeal('请复核测试限制');assert.equal(f.chat.safety.error,'');assert.equal(f.chat.safety.appeals.length,1);
  const {AccountSecurityStore}=f.loadSource('model/AccountSecurityStore'),account=new AccountSecurityStore(f.chat);await account.closeAccount(password,'native_safety');assert.equal(account.error,'');assert.equal(f.chat.user,null);
});
