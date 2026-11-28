import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../server/app.mjs';
import { nativeClient } from './native-runtime.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check){for(let i=0;i<160;i++){if(check())return;await delay(25);}assert.fail('请求没有进入预期状态');}
async function fixture(t){
  const app=await createApp({dbPath:':memory:'}),{port}=await app.listen(0,'127.0.0.1'),runtime=nativeClient();
  runtime.chat.baseURL=`http://127.0.0.1:${port}`;await runtime.chat.initialize();
  await runtime.chat.authenticate('native_secure','password123','纸笺',true);
  const {AccountSecurityStore}=runtime.loadSource('model/AccountSecurityStore'),account=new AccountSecurityStore(runtime.chat);
  t.after(async()=>{runtime.faults.release?.();account.reset();runtime.chat.dispose();runtime.social.dispose();await app.close();});
  return {...runtime,account};
}
test('native account overview loads actual identity and native login metadata',async t=>{
  const f=await fixture(t);await f.account.load();assert.equal(f.account.error,'');assert.equal(f.account.data.username,'native_secure');
  assert.equal(f.account.data.records.length,1);assert.equal(f.account.data.records[0].client,'HarmonyOS 手机');assert.equal(f.account.data.records[0].current,true);
});
test('native password validation and server rejection preserve the current login; success removes the saved session',async t=>{
  const f=await fixture(t);let removed=0;f.chat.sessionVault={clear(){removed++;}};
  await f.account.changePassword('password123','newpassword123','different');assert.match(f.account.error,/不一致/);assert.ok(f.chat.user);
  await f.account.changePassword('wrongpass','newpassword123','newpassword123');assert.match(f.account.error,/当前密码/);assert.ok(f.chat.user);
  await f.account.changePassword('password123','newpassword123','newpassword123');assert.equal(f.chat.user,null);assert.equal(f.chat.api.token,'');assert.ok(removed>0);assert.match(f.chat.notice,/密码已更新/);
  await f.chat.authenticate('native_secure','newpassword123','',false);assert.equal(f.chat.user.username,'native_secure');
});
test('a summary response from an earlier login cannot replace a newer account summary',async t=>{
  const f=await fixture(t);f.faults.holdPath='/api/account/security';f.faults.holdMethod='GET';const old=f.account.load();await until(()=>f.faults.held);
  await f.chat.logout();await f.chat.authenticate('native_secure_next','password123','新账号',true);await f.account.load();
  assert.equal(f.account.data.username,'native_secure_next');f.faults.release();await old;assert.equal(f.account.data.username,'native_secure_next');
});
test('an accepted password change with a delayed response cannot sign out a newer login',async t=>{
  const f=await fixture(t);f.chat.api.stop();f.faults.holdPath='/api/account/password';
  const old=f.account.changePassword('password123','newpassword123','newpassword123');await until(()=>f.faults.held);
  await f.chat.logout(false);await f.chat.authenticate('native_secure_new_owner','password123','新账号',true);
  f.faults.release();await old;assert.equal(f.chat.user.username,'native_secure_new_owner');assert.ok(f.chat.api.token);
});
test('native close-account flow requires exact ID and clears only after server acceptance',async t=>{
  const f=await fixture(t);
  await f.account.closeAccount('password123','wrong-id');assert.match(f.account.error,/完整/);assert.ok(f.chat.user);
  await f.account.closeAccount('wrongpass','native_secure');assert.match(f.account.error,/密码/);assert.ok(f.chat.user);
  await f.account.closeAccount('password123','native_secure');assert.equal(f.chat.user,null);assert.equal(f.chat.api.token,'');assert.match(f.chat.notice,/已注销/);
});
