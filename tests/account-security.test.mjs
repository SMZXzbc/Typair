import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.mjs';

async function fixture(t) {
  const app=await createApp({dbPath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');
  t.after(()=>app.close());
  async function api(path,token,body,status=200,client='harmonyos') {
    const response=await fetch(`http://127.0.0.1:${port}/api${path}`,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-Typair-Client':client,...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const json=await response.json();assert.equal(response.status,status,JSON.stringify(json));return status<400?json.data:json.error;
  }
  const register=username=>api('/auth/register',null,{username,password:'password123',nickname:username},201);
  return {app,api,register};
}
test('security summary is owner-only, uses real login records and never returns credentials or IPs',async t=>{
  const f=await fixture(t),a=await f.register('secure_owner'),b=await f.register('secure_other');
  await f.api('/account/security',null,undefined,401);
  const result=await f.api('/account/security?userId='+b.user.id,a.token);
  assert.equal(result.username,'secure_owner');assert.equal(result.records.length,1);assert.equal(result.records[0].client,'HarmonyOS 手机');assert.equal(result.records[0].current,true);
  assert.equal(result.currentLoginAt,result.records[0].createdAt);assert.doesNotMatch(JSON.stringify(result),/token|password|session_hash|127\.0\.0\.1/);
  const legacy=await f.api('/auth/login',null,{username:'secure_owner',password:'password123'},200,'');
  const later=await f.api('/account/security',legacy.token);assert.equal(later.records.length,2);assert.equal(later.records.filter(r=>r.current).length,1);
  assert.equal((await f.api('/account/security',b.token)).records.length,1);
});
test('an existing session without audit history remains usable and does not invent a login record',async t=>{
  const f=await fixture(t),a=await f.register('secure_legacy');
  f.app.db.prepare('DELETE FROM account_login_records WHERE user_id=?').run(a.user.id);
  const summary=await f.api('/account/security',a.token);
  assert.equal(summary.currentLoginAt,null);assert.deepEqual(summary.records,[]);
  await f.api('/me',a.token);
  const next=await f.api('/auth/login',null,{username:'secure_legacy',password:'password123'});
  const recorded=await f.api('/account/security',next.token);
  assert.equal(recorded.records.length,1);assert.equal(recorded.records[0].current,true);
});

test('incorrect current passwords do not sign out and valid change revokes all previous sessions',async t=>{
  const f=await fixture(t),a=await f.register('secure_password');
  const second=await f.api('/auth/login',null,{username:'secure_password',password:'password123'});
  await f.api('/account/password',a.token,{currentPassword:'wrongpass',newPassword:'newpassword123'},403);
  await f.api('/me',a.token);await f.api('/account/password',a.token,{currentPassword:'password123',newPassword:'short'},400);
  await f.api('/account/password',a.token,{currentPassword:'password123',newPassword:'newpassword123'});
  await f.api('/me',a.token,undefined,401);await f.api('/me',second.token,undefined,401);
  await f.api('/auth/login',null,{username:'secure_password',password:'password123'},401);
  const next=await f.api('/auth/login',null,{username:'secure_password',password:'newpassword123'});assert.equal(next.user.id,a.user.id);
});
test('password verification is rate-limited without invalidating the current session',async t=>{
  const f=await fixture(t),a=await f.register('secure_limit');
  for(let i=0;i<8;i++) await f.api('/account/password',a.token,{currentPassword:'wrongpass',newPassword:'newpassword123'},403);
  await f.api('/account/password',a.token,{currentPassword:'wrongpass',newPassword:'newpassword123'},429);await f.api('/me',a.token);
});
test('closing requires password and exact ID; anonymizes only the owner and retains the peer formal record',async t=>{
  const f=await fixture(t),a=await f.register('secure_close'),b=await f.register('secure_survivor');
  const request=await f.api('/friends/requests',a.token,{userId:b.user.id});await f.api(`/friends/requests/${request.id}/accept`,b.token,{});
  const conversation=await f.api('/conversations/friend',a.token,{userId:b.user.id});
  await f.api(`/conversations/${conversation.id}/messages`,a.token,{text:'正式消息仍在对方记录中',clientMessageId:'account-close-message'},201);
  await f.api('/social/profile',a.token,{bio:'私有资料',interests:['我的爱好']});
  await f.api('/account/close',a.token,{currentPassword:'wrongpass',confirmation:'secure_close'},403);
  await f.api('/account/close',a.token,{currentPassword:'password123',confirmation:'wrong-id'},400);await f.api('/me',a.token);
  await f.api('/account/close',a.token,{currentPassword:'password123',confirmation:'secure_close'});
  await f.api('/me',a.token,undefined,401);await f.api('/auth/login',null,{username:'secure_close',password:'password123'},401);
  assert.equal((await f.api('/bootstrap',b.token)).friends.length,0);
  const history=await f.api(`/conversations/${conversation.id}/messages`,b.token);assert.equal(history.messages[0].text,'正式消息仍在对方记录中');
  const detail=await f.api(`/conversations/${conversation.id}`,b.token);assert.equal(detail.conversation.peer.nickname,'已注销用户');assert.equal(detail.conversation.peer.username,'');
  await f.api('/social/profiles/'+a.user.id,b.token,undefined,404);
  assert.equal((await f.api('/users?query=closed_',b.token)).length,0);
  await f.api('/friends/requests',b.token,{userId:a.user.id},404);
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM social_profiles WHERE user_id=?').get(a.user.id).n,0);
  assert.equal(f.app.db.prepare('SELECT COUNT(*) AS n FROM account_login_records WHERE user_id=?').get(a.user.id).n,0);
  assert.equal((await f.api('/me',b.token)).username,'secure_survivor');
});
test('parallel password changes can commit only once and a stale old password cannot create a fresh login',async t=>{
  const f=await fixture(t),a=await f.register('secure_parallel');
  const invoke=async next=>{
    const response=await fetch(`http://127.0.0.1:${f.app.server.address().port}/api/account/password`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.token},body:JSON.stringify({currentPassword:'password123',newPassword:next})});return response.status;
  };
  const statuses=await Promise.all([invoke('nextPasswordA'),invoke('nextPasswordB')]);assert.equal(statuses.filter(s=>s===200).length,1);assert.ok(statuses.some(s=>s===401||s===409));
  await f.api('/auth/login',null,{username:'secure_parallel',password:'password123'},401);
});
