import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeClient} from './native-runtime.mjs';
import {createApp} from '../../server/app.mjs';
test('native consent is unselected, persists its version and refuses unverified minor access',async()=>{
 const values=new Map(),pref={getSync:(key,fallback)=>values.has(key)?values.get(key):fallback,putSync:(key,value)=>values.set(key,value),flush:async()=>{}};
 const f=nativeClient({kits:{'@kit.ArkData':{preferences:{getPreferences:async()=>pref}}}}),{LegalStore}=f.loadSource('model/LegalStore');
 const policy=new LegalStore();await policy.initialize({});assert.equal(policy.accepted,false);assert.equal(policy.canAccept(),false);
 policy.privacyChecked=true;policy.termsChecked=true;policy.ageBand='child';assert.equal(await policy.accept(),false);assert.equal(values.size,0);
 policy.ageBand='adult';assert.equal(await policy.accept(),true);assert.ok(policy.receipt());
 policy.resetSelection();assert.equal(policy.canAccept(),false);assert.equal(policy.ageBand,'');
 assert.equal(policy.privacyChecked,false);assert.equal(policy.termsChecked,false);
 policy.ageBand='child';assert.equal(policy.receipt().ageBand,'adult');
 const again=new LegalStore();await again.initialize({});assert.equal(again.accepted,true);assert.equal(again.ageBand,'');
 values.set('policyVersion','outdated');const changed=new LegalStore();await changed.initialize({});assert.equal(changed.accepted,false);
 await policy.withdraw();const withdrawn=new LegalStore();await withdrawn.initialize({});assert.equal(withdrawn.accepted,false);
 f.chat.dispose();f.social.dispose();
});
test('native service startup for an explicit auth action leaves the saved session untouched',async t=>{
 const f=nativeClient();let reads=0;
 f.chat.sessionVault={read:()=>{reads++;return null;}};
 t.after(()=>{f.chat.dispose();f.social.dispose();});
 await f.chat.initialize(false);
 assert.equal(reads,0);assert.equal(f.chat.sessionState,'signed-out');
 await f.chat.restoreSession();assert.equal(reads,1);
});
test('native auth carries consent to a real enforced server and records it without losing account identity',async t=>{
 const app=await createApp({dbPath:':memory:',enforceCompliance:true,env:{}}),{port}=await app.listen(0,'127.0.0.1'),f=nativeClient();
 t.after(async()=>{f.chat.dispose();f.social.dispose();await app.close();});
 const policy=f.loadSource('model/LegalStore').legal;policy.ageBand='adult';policy.privacyChecked=true;policy.termsChecked=true;await policy.accept();
 await f.chat.initialize();await f.chat.saveServer(`http://127.0.0.1:${port}`);await f.chat.authenticate('native_legal','password123','隐私测试',true);
 const record=app.db.prepare('SELECT * FROM account_consents WHERE user_id=?').get(f.chat.user.id);assert.equal(record.age_band,'adult');assert.equal(record.policy_version,policy.receipt().policyVersion);
});
test('native production requests and streams cannot start before consent',async()=>{
 const f=nativeClient({serviceEndpoint:{production:true,origin:'https://api.typair.example'}}),{ApiClient}=f.loadSource('network/ApiClient'),api=new ApiClient();
 await assert.rejects(api.request('/health'),/隐私政策/);await assert.rejects(api.binary('/chat/media/test'),/隐私政策/);api.connect();api.stop();f.chat.dispose();f.social.dispose();
});
