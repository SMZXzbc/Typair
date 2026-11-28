import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { createAliyunSms } from './aliyun-sms.mjs';

const MINUTE = 60_000, DAY = 86_400_000;
export function createIdentityVerification(ctx, options = {}) {
  const { db, query, run, transaction, fail, readBody, ok, authenticate } = ctx;
  const env = options.env ?? {}, enforced = options.enforced === true;
  // Test senders can only be injected by in-process test code, never by a request or env mode.
  const provider = options.sender ?? createAliyunSms(env, options.fetcher);
  const pepper = env.IDENTITY_PHONE_PEPPER ?? options.pepper ?? '';
  if (provider && (typeof pepper !== 'string' || pepper.length < 32)) throw new Error('IDENTITY_PEPPER_REQUIRED');
  const memoryKey = randomBytes(32), challenges = new Map();
  const clock = options.clock ?? Date.now;
  db.exec(`CREATE TABLE IF NOT EXISTS account_identity (
    user_id TEXT PRIMARY KEY REFERENCES users(id),phone_hash TEXT NOT NULL UNIQUE,masked_phone TEXT NOT NULL,
    provider TEXT NOT NULL,verified_at TEXT NOT NULL,consented_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS identity_send_limits (bucket TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL,last_sent INTEGER NOT NULL);`);
  const phoneHash = value => createHmac('sha256', pepper).update('typair:identity:' + value).digest('hex');
  const proofHash = (id, code) => createHmac('sha256', memoryKey).update(id + ':' + code).digest();
  function status(userId) {
    const row = query('SELECT masked_phone,verified_at,provider FROM account_identity WHERE user_id=?', userId);
    return { required: enforced, configured: Boolean(provider), provider: provider ? 'aliyun-sms' : '', verified: Boolean(row),
      maskedPhone: row?.masked_phone ?? '', verifiedAt: row?.verified_at ?? null, ageVerified: false };
  }
  const verified = userId => !enforced || Boolean(query('SELECT 1 FROM account_identity WHERE user_id=?', userId));
  function requireVerified(request, userId) {
    if (!enforced || verified(userId)) return;
    const path = new URL(request.url, 'http://local').pathname;
    if (request.method === 'GET' && ['/api/me', '/api/bootstrap'].includes(path) || path === '/api/auth/logout' || path.startsWith('/api/account/') || path.startsWith('/api/safety/')) return;
    fail(403, 'IDENTITY_REQUIRED', provider ? '请先在身份核验中验证本人手机号后再使用通讯功能' : '身份核验服务尚未开通，暂不能使用通讯功能；仍可管理账号、申诉或注销');
  }
  function sweep() {
    const time = clock();
    for (const [id, item] of challenges) if (item.expiresAt <= time) challenges.delete(id);
    run('DELETE FROM identity_send_limits WHERE last_sent<?', time - DAY);
  }
  function reserve(userId, phone, request) {
    sweep();
    if (challenges.size >= 2000) fail(429, 'TRY_LATER', '当前核验较多，请稍后重试');
    const time = clock(), day = Math.floor(time / DAY) * DAY;
    // Socket address is used rather than trusting client supplied proxy headers.
    const buckets = [[`user:${userId}`, 5, true], [`phone:${phoneHash(phone)}`, 5, true],
      [`network:${phoneHash(request.socket?.remoteAddress ?? 'unknown')}`, 30, false], ['global', 100, false]];
    transaction(() => {
      for (const [key, limit, cooldown] of buckets) {
        const old = query('SELECT * FROM identity_send_limits WHERE bucket=?', key);
        if (old && (cooldown && time - old.last_sent < MINUTE || old.window_start === day && old.count >= limit)) fail(429, 'IDENTITY_RATE_LIMIT', '验证码发送较频繁，请稍后重试');
      }
      for (const [key] of buckets) run(`INSERT INTO identity_send_limits VALUES(?,?,1,?) ON CONFLICT(bucket) DO UPDATE SET
        count=CASE WHEN window_start=excluded.window_start THEN count+1 ELSE 1 END,window_start=excluded.window_start,last_sent=excluded.last_sent`, key, day, time);
    });
  }
  function remove(userId) {
    run('DELETE FROM account_identity WHERE user_id=?', userId);
    run('DELETE FROM identity_send_limits WHERE bucket=?', `user:${userId}`);
    for (const [id, item] of challenges) if (item.userId === userId) challenges.delete(id);
  }
  async function route(request, response, url, auth) {
    const path = url.pathname;
    if (!path.startsWith('/api/account/identity')) return false;
    if (path === '/api/account/identity' && request.method === 'GET') { ok(response, status(auth.userId)); return true; }
    if (request.method !== 'POST' || !['/api/account/identity/send', '/api/account/identity/verify'].includes(path)) return false;
    if (!provider) fail(503, 'IDENTITY_UNAVAILABLE', '手机号核验服务尚未开通，请联系运营者；不要通过邮件发送验证码或证件');
    const body = await readBody(request);
    if (query('SELECT 1 FROM account_identity WHERE user_id=?', auth.userId)) fail(409, 'IDENTITY_ALREADY_VERIFIED', '此账号已核验，变更手机号请联系运营者核查');
    if (path.endsWith('/send')) {
      if (body.consent !== true) fail(400, 'IDENTITY_CONSENT_REQUIRED', '请阅读并主动同意本次手机号核验说明');
      if (typeof body.phone !== 'string' || !/^1[3-9]\d{9}$/.test(body.phone)) fail(400, 'VALIDATION', '请输入中国大陆11位手机号');
      reserve(auth.userId, body.phone, request);
      for (const [id, item] of challenges) if (item.userId === auth.userId) challenges.delete(id);
      const id = randomUUID(), code = String(randomInt(100000, 1000000)), time = clock();
      const item = { userId: auth.userId, sessionHash: auth.tokenHash, phoneHash: phoneHash(body.phone), maskedPhone: body.phone.slice(0, 3) + '****' + body.phone.slice(-4),
        codeHash: proofHash(id, code), attempts: 0, expiresAt: time + 5 * MINUTE, consentedAt: new Date(time).toISOString(), pending: true };
      challenges.set(id, item);
      try { await provider.send(body.phone, code); }
      catch { challenges.delete(id); fail(503, 'IDENTITY_SEND_FAILED', '验证码暂未发送成功，请稍后重试'); }
      // Logout, consent withdrawal or account deletion can happen during the provider request.
      try { authenticate(request); } catch (error) { challenges.delete(id); throw error; }
      if (challenges.get(id) !== item || item.expiresAt <= clock()) fail(409, 'IDENTITY_CHALLENGE_EXPIRED', '本次核验已失效，请重新获取');
      item.pending = false;
      ok(response, { challengeId: id, expiresAt: item.expiresAt, retryAfter: 60 }); return true;
    }
    sweep();
    const item = typeof body.challengeId === 'string' ? challenges.get(body.challengeId) : null;
    if (!item || item.pending || item.userId !== auth.userId || item.sessionHash !== auth.tokenHash) fail(400, 'IDENTITY_CHALLENGE_EXPIRED', '本次验证码已失效，请在获取验证码的设备重新操作');
    if (typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) fail(400, 'VALIDATION', '请输入六位验证码');
    ++item.attempts;
    if (!timingSafeEqual(proofHash(body.challengeId, body.code), item.codeHash)) {
      if (item.attempts >= 5) challenges.delete(body.challengeId);
      fail(403, 'IDENTITY_CODE_INVALID', '验证码不正确或已失效');
    }
    challenges.delete(body.challengeId);
    transaction(() => {
      if (query('SELECT 1 FROM account_identity WHERE phone_hash=?', item.phoneHash)) fail(409, 'IDENTITY_PHONE_IN_USE', '该手机号已用于其他账号，请联系运营者核查');
      run('INSERT INTO account_identity VALUES(?,?,?,?,?,?)', auth.userId, item.phoneHash, item.maskedPhone, 'aliyun-sms', new Date(clock()).toISOString(), item.consentedAt);
    });
    ok(response, status(auth.userId)); return true;
  }
  return { route, requireVerified, verified, remove, status };
}
