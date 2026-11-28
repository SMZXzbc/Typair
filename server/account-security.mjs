import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCallback);

export function createAccountSecurity(ctx) {
  const { db, query, all, run, transaction, fail, readBody, ok, authenticate, revoke, changed, huaweiStatus, onClose } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS account_login_records (
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),session_hash TEXT NOT NULL,client TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS account_login_owner ON account_login_records(user_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS closed_accounts (user_id TEXT PRIMARY KEY REFERENCES users(id),closed_at TEXT NOT NULL);`);
  const failures = new Map();
  const closed = id => Boolean(query('SELECT 1 FROM closed_accounts WHERE user_id=?', id));
  function recordLogin(userId, sessionHash, request) {
    const client = request?.headers['x-typair-client'] === 'harmonyos' ? 'HarmonyOS 手机' : '其他客户端';
    run('INSERT INTO account_login_records VALUES(?,?,?,?,?)', randomUUID(), userId, sessionHash, client, new Date().toISOString());
    run('DELETE FROM account_login_records WHERE user_id=? AND id NOT IN (SELECT id FROM account_login_records WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 50)', userId, userId);
  }
  async function verifyPassword(request, auth, password) {
    if (typeof password !== 'string' || password.length < 1 || password.length > 128) fail(400, 'VALIDATION', '请输入当前登录密码');
    const time = Date.now(), attempts = failures.get(auth.userId);
    if (attempts && time-attempts.time < 60_000 && attempts.count >= 8) fail(429, 'TRY_LATER', '尝试较多，请一分钟后重试');
    failures.set(auth.userId, {time,count:attempts && time-attempts.time < 60_000 ? attempts.count+1 : 1});
    if (failures.size > 1000) failures.delete(failures.keys().next().value);
    const before = query('SELECT * FROM users WHERE id=?',auth.userId);
    const candidate = await scrypt(password, before.password_salt,64);
    authenticate(request);
    const current = query('SELECT * FROM users WHERE id=?',auth.userId);
    if (closed(auth.userId) || current.password_hash !== before.password_hash || current.password_salt !== before.password_salt) fail(409,'CREDENTIAL_CHANGED','账号信息已更新，请重新确认');
    if (!timingSafeEqual(candidate,Buffer.from(before.password_hash,'hex'))) fail(403,'CURRENT_PASSWORD','当前密码不正确');
    return before;
  }
  async function route(request,response,url,auth) {
    if (!url.pathname.startsWith('/api/account/')) return false;
    if (url.pathname === '/api/account/security' && request.method === 'GET') {
      const account = query('SELECT username,created_at FROM users WHERE id=?',auth.userId);
      const current = query('SELECT created_at FROM account_login_records WHERE user_id=? AND session_hash=?',auth.userId,auth.tokenHash);
      const records = all('SELECT id,client,created_at,session_hash FROM account_login_records WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 20',auth.userId)
        .map(row=>({id:row.id,client:row.client,createdAt:row.created_at,current:row.session_hash===auth.tokenHash}));
      ok(response,{username:account.username,createdAt:account.created_at,currentLoginAt:current?.created_at??null,records,huawei:huaweiStatus?.(auth.userId)});return true;
    }
    if (url.pathname === '/api/account/password' && request.method === 'POST') {
      const body = await readBody(request);
      if (typeof body.newPassword !== 'string' || body.newPassword.length < 8 || body.newPassword.length > 128) fail(400,'VALIDATION','新密码需为 8–128 位');
      if (body.newPassword === body.currentPassword) fail(400,'VALIDATION','新密码不能与当前密码相同');
      const before = await verifyPassword(request,auth,body.currentPassword);
      const salt = randomBytes(16).toString('hex'), hash = (await scrypt(body.newPassword,salt,64)).toString('hex');
      authenticate(request);
      transaction(()=>{
        if (query('SELECT password_hash FROM users WHERE id=?',auth.userId).password_hash!==before.password_hash) fail(409,'CREDENTIAL_CHANGED','密码已更新，请重新登录');
        run('UPDATE users SET password_hash=?,password_salt=? WHERE id=?',hash,salt,auth.userId);
        run('DELETE FROM sessions WHERE user_id=?',auth.userId);
      });
      failures.delete(auth.userId);revoke(auth.userId);ok(response,{ok:true});return true;
    }
    if (url.pathname === '/api/account/close' && request.method === 'POST') {
      const body=await readBody(request), before=await verifyPassword(request,auth,body.currentPassword);
      if (body.confirmation !== before.username) fail(400,'CONFIRMATION','请完整输入当前 Typair ID 确认');
      transaction(()=>{
        // An anonymous author key remains for messages in the other person's records.
        run('INSERT INTO closed_accounts VALUES(?,?)',auth.userId,new Date().toISOString());
        run('UPDATE users SET username=?,nickname=?,avatar=?,password_hash=?,password_salt=? WHERE id=?','closed_'+randomUUID(),'已注销用户','◌',randomBytes(64).toString('hex'),randomBytes(16).toString('hex'),auth.userId);
        for(const [table,column] of [['social_profiles','user_id'],['social_media','owner_id'],['sessions','user_id'],['account_login_records','user_id'],['chat_expressions','owner_id'],['chat_codeword_acceptances','user_id'],['chat_codewords','owner_id'],['chat_preferences','user_id'],['chat_mutations','user_id'],['conversation_list_actions','user_id'],['conversation_state','user_id'],['social_reads','user_id']]) run(`DELETE FROM ${table} WHERE ${column}=?`,auth.userId);
        run('DELETE FROM friend_requests WHERE from_id=? OR to_id=?',auth.userId,auth.userId);
        run('DELETE FROM huawei_bindings WHERE user_id=?',auth.userId);
        for (const table of ['account_consents', 'account_identity', 'safety_accounts']) {
          if (query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", table)) {
            run(`DELETE FROM ${table} WHERE user_id=?`, auth.userId);
          }
        }
        run('DELETE FROM huawei_challenges WHERE owner_id=?',auth.userId);
        onClose?.(auth.userId);
        run('DELETE FROM friendships WHERE low_id=? OR high_id=?',auth.userId,auth.userId);
        run('DELETE FROM chat_media WHERE owner_id=? AND message_id IS NULL',auth.userId);
        if(query("SELECT 1 FROM sqlite_master WHERE name='same_page_invites'")) {
          run('DELETE FROM same_page_invites WHERE sender_id=? OR recipient_id=?',auth.userId,auth.userId);
          run('DELETE FROM same_page_preferences WHERE user_id=?',auth.userId);
        }
      });
      failures.delete(auth.userId);revoke(auth.userId);changed(auth.userId);ok(response,{ok:true});return true;
    }
    return false;
  }
  return {route,closed,recordLogin,verifyPassword};
}
