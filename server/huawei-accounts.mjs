import { randomBytes, randomUUID, createHash, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { createHuaweiIdentity } from './huawei-identity.mjs';
const scrypt=promisify(scryptCallback);
const hash=value=>createHash('sha256').update(value).digest('hex');

export function createHuaweiAccounts(ctx,options={}) {
  const {db,query,run,transaction,fail,readBody,ok,authenticate,newSession,revoke,verifyPassword,isClosed}=ctx;
  const verifier=createHuaweiIdentity(options);
  db.exec(`CREATE TABLE IF NOT EXISTS huawei_bindings (
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL UNIQUE REFERENCES users(id),subject_hash TEXT NOT NULL UNIQUE,bound_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS huawei_challenges (
    id TEXT PRIMARY KEY,purpose TEXT NOT NULL,nonce_hash TEXT NOT NULL,owner_id TEXT REFERENCES users(id),session_hash TEXT,expires_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS huawei_challenge_expiry ON huawei_challenges(expires_at);`);
  const attempts=new Map();
  function requireConfigured(){if(!verifier)fail(503,'HUAWEI_UNAVAILABLE','华为账号服务暂不可用，请稍后重试');}
  function throttle(request) {
    const key=request.socket.remoteAddress,time=Date.now(),old=attempts.get(key);
    if(old&&time-old.time<60_000&&old.count>=15)fail(429,'TRY_LATER','操作较频繁，请一分钟后重试');
    attempts.set(key,{time:old&&time-old.time<60_000?old.time:time,count:old&&time-old.time<60_000?old.count+1:1});
    if(attempts.size>5000)attempts.delete(attempts.keys().next().value);
  }
  const status=userId=>{const binding=query('SELECT bound_at FROM huawei_bindings WHERE user_id=?',userId);return {configured:!!verifier,bound:!!binding,boundAt:binding?.bound_at??null};};
  async function proof(request,body,purpose,auth=null){
    requireConfigured();
    if(typeof body.challengeId!=='string'||body.challengeId.length>64)fail(400,'HUAWEI_PROOF_INVALID','请重新进行华为授权');
    // Consumption precedes every await: a proof cannot race two operations.
    const challenge=transaction(()=>{
      const row=query('SELECT * FROM huawei_challenges WHERE id=?',body.challengeId);
      if(!row||row.expires_at<=Date.now()||row.purpose!==purpose||auth&&(row.owner_id!==auth.userId||row.session_hash!==auth.tokenHash)||!auth&&row.owner_id)fail(400,'HUAWEI_CHALLENGE_EXPIRED','本次验证已失效，请重新授权');
      run('DELETE FROM huawei_challenges WHERE id=?',row.id);return row;
    });
    let subject;
    try{subject=await verifier.verify(body.idToken,challenge.nonce_hash);}
    catch(error){if(error.message==='HUAWEI_KEYS_UNAVAILABLE'||error.name==='TimeoutError'||error.name==='TypeError')fail(503,'HUAWEI_UNAVAILABLE','暂时无法验证华为账号，请稍后重试');fail(403,'HUAWEI_PROOF_INVALID','华为身份验证未通过，请重新授权');}
    if(auth)authenticate(request);
    return subject;
  }
  async function route(request,response,url){
    const path=url.pathname,method=request.method;
    if(method==='GET'&&path==='/api/auth/huawei/status'){ok(response,{configured:!!verifier});return true;}
    if(method==='GET'&&path==='/api/account/huawei'){const auth=authenticate(request);ok(response,status(auth.userId));return true;}
    if(method!=='POST'||!['/api/auth/huawei/challenge','/api/auth/huawei/login','/api/auth/huawei/reset','/api/account/huawei/bind','/api/account/huawei/unbind'].includes(path))return false;
    requireConfigured();throttle(request);const body=await readBody(request);
    if(path==='/api/auth/huawei/challenge'){
      const purpose=body.purpose;
      if(!['login','reset','bind','unbind'].includes(purpose))fail(400,'VALIDATION','验证用途无效');
      let auth=null;
      if(['bind','unbind'].includes(purpose)){auth=authenticate(request);await verifyPassword(request,auth,body.currentPassword);}
      run('DELETE FROM huawei_challenges WHERE expires_at<=?',Date.now());
      if(query('SELECT COUNT(*) AS n FROM huawei_challenges').n>=2000)fail(429,'TRY_LATER','当前验证较多，请稍后重试');
      const id=randomUUID(),nonce=randomBytes(32).toString('base64url'),expiresAt=Date.now()+300_000;
      run('INSERT INTO huawei_challenges VALUES(?,?,?,?,?,?)',id,purpose,hash(nonce),auth?.userId??null,auth?.tokenHash??null,expiresAt);
      ok(response,{id,nonce,state:id,expiresAt});return true;
    }
    if(path.startsWith('/api/account/huawei/')){
      const auth=authenticate(request),purpose=path.endsWith('/bind')?'bind':'unbind',subject=await proof(request,body,purpose,auth);
      const owner=query('SELECT * FROM huawei_bindings WHERE user_id=?',auth.userId),existing=query('SELECT * FROM huawei_bindings WHERE subject_hash=?',subject);
      if(purpose==='bind'){
        if(existing&&existing.user_id!==auth.userId)fail(409,'HUAWEI_ALREADY_BOUND','这个华为账号已绑定其他 Typair 账号');
        if(owner&&owner.subject_hash!==subject)fail(409,'HUAWEI_ALREADY_BOUND','请先解除当前华为账号绑定');
        transaction(()=>{if(!owner)run('INSERT INTO huawei_bindings VALUES(?,?,?,?)',randomUUID(),auth.userId,subject,new Date().toISOString());run('DELETE FROM huawei_challenges WHERE owner_id=?',auth.userId);});
        ok(response,status(auth.userId));return true;
      }
      if(!owner||owner.subject_hash!==subject)fail(403,'HUAWEI_ACCOUNT_MISMATCH','请使用已绑定的华为账号验证');
      transaction(()=>{run('DELETE FROM huawei_bindings WHERE user_id=?',auth.userId);run('DELETE FROM huawei_challenges WHERE owner_id=?',auth.userId);run('DELETE FROM sessions WHERE user_id=?',auth.userId);});
      revoke(auth.userId);ok(response,{ok:true});return true;
    }
    const purpose=path.endsWith('/login')?'login':'reset';
    if(purpose==='reset'&&(typeof body.username!=='string'||!/^[A-Za-z0-9_.-]{3,32}$/.test(body.username)||typeof body.newPassword!=='string'||body.newPassword.length<8||body.newPassword.length>128))fail(400,'VALIDATION','请输入正确的 Typair ID 和 8–128 位新密码');
    const subject=await proof(request,body,purpose),binding=query('SELECT * FROM huawei_bindings WHERE subject_hash=?',subject);
    if(!binding||isClosed(binding.user_id))fail(403,'HUAWEI_NOT_BOUND','此华为账号尚未绑定 Typair，请先使用账号密码登录并绑定');
    if(purpose==='login'){ok(response,newSession(binding.user_id,request,body.consent));return true;}
    const before=query('SELECT username,password_hash,password_salt FROM users WHERE id=?',binding.user_id);
    if(before.username.toLowerCase()!==body.username.toLowerCase())fail(403,'HUAWEI_ACCOUNT_MISMATCH','华为账号与要找回的 Typair 账号不匹配');
    const salt=randomBytes(16).toString('hex'),passwordHash=(await scrypt(body.newPassword,salt,64)).toString('hex');
    transaction(()=>{
      const latest=query('SELECT * FROM huawei_bindings WHERE id=? AND user_id=?',binding.id,binding.user_id),user=query('SELECT password_hash,password_salt FROM users WHERE id=?',binding.user_id);
      if(!latest||isClosed(binding.user_id)||user.password_hash!==before.password_hash||user.password_salt!==before.password_salt)fail(409,'CREDENTIAL_CHANGED','账号信息已变化，请重新验证');
      run('UPDATE users SET password_hash=?,password_salt=? WHERE id=?',passwordHash,salt,binding.user_id);run('DELETE FROM sessions WHERE user_id=?',binding.user_id);run('DELETE FROM huawei_challenges WHERE owner_id=?',binding.user_id);
    });
    revoke(binding.user_id);ok(response,{ok:true});return true;
  }
  return {route,status};
}
