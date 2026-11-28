import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/app.mjs';
import {LEGAL_VERSION} from '../server/legal.mjs';
const consent={policyVersion:LEGAL_VERSION,termsVersion:LEGAL_VERSION,ageBand:'adult',privacy:true,terms:true};
async function fixture(t){
 const app=await createApp({dbPath:':memory:',enforceCompliance:true,env:{}});const {port}=await app.listen(0,'127.0.0.1');t.after(()=>app.close());
 async function request(path,{token,body,method=body?'POST':'GET',status=200}={}){
   const res=await fetch(`http://127.0.0.1:${port}${path}`,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
   const data=await res.json();assert.equal(res.status,status,JSON.stringify(data));return data.data||data.error;
 }
 return {app,request,origin:`http://127.0.0.1:${port}`};
}
test('public policies are readable without account or scripts and expose the actual operator and version',async t=>{
 const f=await fixture(t),status=await f.request('/api/legal/status');assert.equal(status.policyVersion,LEGAL_VERSION);assert.equal(status.minorVerificationAvailable,false);
 for(const link of status.links){const response=await fetch(f.origin+link.url),html=await response.text();assert.equal(response.status,200);assert.match(html,/示例运营者/);assert.match(html,/operator@example\.com/);assert.ok(html.includes(LEGAL_VERSION));assert.doesNotMatch(html,/<script\b/);}
});
test('production automatically enforces active explicit consent and rejects minors before account creation',async t=>{
 const app=await createApp({dbPath:':memory:',env:{NODE_ENV:'production',PUBLIC_ORIGIN:'https://api.typair.example',TRUST_PROXY:'1'}});const {port}=await app.listen(0,'127.0.0.1');t.after(()=>app.close());
 for(const [value,expected]of[[null,428],[{...consent,privacy:false},428],[{...consent,policyVersion:'old'},428],[{...consent,ageBand:''},400],[{...consent,ageBand:'minor'},403],[{...consent,ageBand:'child'},403]]){
   const response=await fetch(`http://127.0.0.1:${port}/api/auth/register`,{method:'POST',headers:{'content-type':'application/json','x-forwarded-proto':'https'},body:JSON.stringify({username:'minor_test',password:'password123',nickname:'测试',consent:value})});assert.equal(response.status,expected);
 }
 assert.equal(app.db.prepare('SELECT COUNT(*) n FROM users').get().n,0);assert.equal(app.db.prepare('SELECT COUNT(*) n FROM account_consents').get().n,0);
});
test('versioned consent is stored minimally, required on restore and can be renewed without losing the account',async t=>{
 const f=await fixture(t),account=await f.request('/api/auth/register',{body:{username:'privacy_owner',password:'password123',nickname:'测试用户',consent},status:201});
 const row=f.app.db.prepare('SELECT * FROM account_consents WHERE user_id=?').get(account.user.id);assert.equal(row.age_band,'adult');assert.equal(row.policy_version,LEGAL_VERSION);assert.equal(Object.hasOwn(row,'ip'),false);
 f.app.db.prepare("UPDATE account_consents SET policy_version='older'").run();
 assert.equal((await f.request('/api/bootstrap',{token:account.token,status:428})).code,'CONSENT_REQUIRED');
 await f.request('/api/account/consent',{token:account.token,body:consent});
 assert.equal((await f.request('/api/me',{token:account.token})).id,account.user.id);
 await f.request('/api/account/consent',{token:account.token,body:{...consent,ageBand:'child'},status:403});
 assert.equal(f.app.db.prepare('SELECT age_band FROM account_consents').get().age_band,'adult');
});
test('withdrawal revokes all sessions and consent without silently closing or deleting the account',async t=>{
 const f=await fixture(t),body={username:'withdraw_owner',password:'password123',nickname:'保留资料',consent};
 const first=await f.request('/api/auth/register',{body,status:201}),second=await f.request('/api/auth/login',{body});
 await f.request('/api/account/consent/withdraw',{token:first.token,body:{}});
 for(const token of[first.token,second.token])await f.request('/api/me',{token,status:401});
 assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM account_consents').get().n,0);assert.equal(f.app.db.prepare('SELECT COUNT(*) n FROM closed_accounts').get().n,0);assert.equal(f.app.db.prepare('SELECT nickname FROM users').get().nickname,'保留资料');
 const again=await f.request('/api/auth/login',{body});assert.equal(again.user.id,first.user.id);
});
