import { createHash } from 'node:crypto';
import { createHuaweiPush } from './huawei-push.mjs';

const profileFor = hash => createHash('sha256').update('typair-push:' + hash).digest('hex');
const devicePattern = /^[A-Za-z0-9_-]{16,128}$/;

export function createOfflinePush(ctx, options = {}) {
  const { db, query, all, run, fail, readBody, ok, getUser, listState } = ctx;
  const sender = options.pushSender ?? createHuaweiPush(options.env ?? process.env);
  const report = code => { const safe = /^[A-Z_0-9]{1,40}$/.test(code ?? '') ? code : 'PUSH_FAILED'; if (options.onPushError) options.onPushError(safe); else console.warn('[typair] push failed:', safe); };
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_devices (
      device_id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE,
      session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS push_devices_user ON push_devices(user_id);
    CREATE TABLE IF NOT EXISTS push_outbox (
      device_id TEXT NOT NULL REFERENCES push_devices(device_id) ON DELETE CASCADE,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      session_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      next_at INTEGER NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY(device_id,message_id)
    );
    CREATE INDEX IF NOT EXISTS push_outbox_due ON push_outbox(next_at);
  `);
  let stopped = false, running = null;
  const abort = new AbortController();
  const inflight=new Map();
  function eligible(message, userId) {
    if (!message || message.sender_id === userId || getUser(userId, userId)?.presenceMode !== 'online') return false;
    if(ctx.communicationAllowed?.(message.sender_id,userId)===false)return false;
    const conversation = query('SELECT * FROM conversations WHERE id=? AND type=\'friend\' AND status=\'active\'', message.conversation_id);
    if (!conversation || !query('SELECT 1 FROM friendships WHERE pair_key=?', conversation.friend_key)) return false;
    if (!query('SELECT 1 FROM members WHERE conversation_id=? AND user_id=?', conversation.id, userId)) return false;
    if (query('SELECT 1 FROM closed_accounts WHERE user_id IN (?,?)', userId, message.sender_id)) return false;
    const read = query('SELECT last_seq FROM social_reads WHERE conversation_id=? AND user_id=?', conversation.id, userId)?.last_seq ?? 0;
    return message.seq > Math.max(read, listState.floor(conversation.id, userId));
  }
  function enqueue(messageId) {
    if (!sender) return;
    const message = query('SELECT * FROM messages WHERE id=?', messageId);
    if (!message) return; // Temporary rooms live in a different, in-memory database.
    const time = Date.now();
    for (const device of all('SELECT p.* FROM push_devices p JOIN sessions s ON s.token_hash=p.session_hash WHERE s.expires_at>? AND p.user_id<>?', time, message.sender_id)) {
      if (eligible(message, device.user_id)) run('INSERT OR IGNORE INTO push_outbox(device_id,message_id,session_hash,next_at,created_at) VALUES(?,?,?,?,?)', device.device_id, messageId, device.session_hash, time + (options.pushDelayMs ?? 1200), time);
    }
  }
  async function dispatch() {
    const time = Date.now();
    run('DELETE FROM push_outbox WHERE created_at<?', time - 3600_000);
    for (const job of all('SELECT o.*,p.token,p.user_id,p.profile_id FROM push_outbox o JOIN push_devices p USING(device_id) WHERE o.next_at<=? ORDER BY o.next_at LIMIT 50', time)) {
      if (stopped) return;
      const message = query('SELECT * FROM messages WHERE id=?', job.message_id);
      const session = query('SELECT 1 FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>?', job.session_hash, job.user_id, Date.now());
      const device = query('SELECT 1 FROM push_devices WHERE device_id=? AND session_hash=? AND token=?', job.device_id, job.session_hash, job.token);
      const remove = () => run('DELETE FROM push_outbox WHERE device_id=? AND message_id=? AND session_hash=?', job.device_id, job.message_id, job.session_hash);
      if (!session || !device || !eligible(message, job.user_id)) { remove(); continue; }
      const controller=new AbortController(),key=job.device_id+':'+job.message_id;
      inflight.set(key,{controller,message,userId:job.user_id});
      const result = await sender.send({ token: job.token, userId: job.user_id, profileId: job.profile_id, messageId: message.id, conversationId: message.conversation_id,
        notifyId: createHash('sha256').update(message.conversation_id).digest().readUInt32BE() & 0x7fffffff }, AbortSignal.any([abort.signal,controller.signal])).catch(() => ({ ok: false, retry: true, code: 'PUSH_NETWORK' }));
      inflight.delete(key);
      if (stopped) return;
      if(!eligible(message,job.user_id)){remove();continue;}
      if (result.invalidToken) run('DELETE FROM push_devices WHERE device_id=? AND token=?', job.device_id, job.token);
      else if (result.ok || !result.retry || job.attempts >= 5) remove();
      else run('UPDATE push_outbox SET attempts=attempts+1,next_at=? WHERE device_id=? AND message_id=? AND session_hash=?', Date.now() + [1000, 5000, 20_000, 60_000, 300_000, 600_000][job.attempts], job.device_id, job.message_id, job.session_hash);
      if (!result.ok) report(result.code); // Codes only; never tokens or notification payloads.
    }
  }
  function flush() {
    if (!sender || stopped) return Promise.resolve();
    if (!running) running = dispatch().finally(() => { running = null; });
    return running;
  }
  const timer = sender ? setInterval(() => { flush().catch(() => report('PUSH_QUEUE_FAILED')); }, 1000) : null;
  timer?.unref();
  return {
    enqueue, flush,
    cancelDisallowed(){
      for(const job of all('SELECT o.device_id,o.message_id,p.user_id FROM push_outbox o JOIN push_devices p USING(device_id)')){
        const message=query('SELECT * FROM messages WHERE id=?',job.message_id);
        if(!eligible(message,job.user_id))run('DELETE FROM push_outbox WHERE device_id=? AND message_id=?',job.device_id,job.message_id);
      }
      for(const value of inflight.values())if(!eligible(value.message,value.userId))value.controller.abort();
    },
    async route(request, response, url, auth) {
      if (request.method === 'GET' && url.pathname === '/api/push/status') return ok(response, { configured: Boolean(sender), profileId: profileFor(auth.tokenHash) });
      if (request.method !== 'POST' || url.pathname !== '/api/push/device') return false;
      const body = await readBody(request);
      if (typeof body.deviceId !== 'string' || !devicePattern.test(body.deviceId) || typeof body.enabled !== 'boolean') fail(400, 'PUSH_DEVICE_INVALID', '通知设备信息无效');
      if (!body.enabled) {
        run('DELETE FROM push_devices WHERE device_id=? AND session_hash=?', body.deviceId, auth.tokenHash);
        return ok(response, { registered: false });
      }
      if (!sender) fail(503, 'PUSH_NOT_CONFIGURED', '离线提醒尚未开通');
      if (getUser(auth.userId, auth.userId)?.presenceMode !== 'online') fail(409, 'PUSH_PAUSED', '隐身和勿扰状态下暂停提醒');
      if (typeof body.token !== 'string' || body.token.length < 16 || body.token.length > 4096 || /[\s\x00-\x1f]/.test(body.token)) fail(400, 'PUSH_TOKEN_INVALID', '通知凭据无效');
      // Replacing an account/token drops its pending jobs before the new binding.
      const previous = query('SELECT * FROM push_devices WHERE device_id=?', body.deviceId);
      if ((!previous || previous.user_id !== auth.userId) && query('SELECT COUNT(*) AS n FROM push_devices WHERE user_id=?', auth.userId).n >= 8) fail(429, 'PUSH_DEVICE_LIMIT', '通知设备数量已达上限，请先退出不再使用的设备');
      if (previous && (previous.session_hash !== auth.tokenHash || previous.token !== body.token)) run('DELETE FROM push_devices WHERE device_id=?', body.deviceId);
      run('DELETE FROM push_devices WHERE token=? AND device_id<>?', body.token, body.deviceId);
      run(`INSERT INTO push_devices(device_id,token,session_hash,user_id,profile_id,updated_at) VALUES(?,?,?,?,?,?)
        ON CONFLICT(device_id) DO UPDATE SET updated_at=excluded.updated_at`, body.deviceId, body.token, auth.tokenHash, auth.userId, profileFor(auth.tokenHash), Date.now());
      return ok(response, { registered: true });
    },
    async close() { stopped = true; if (timer) clearInterval(timer); abort.abort(); await running; }
  };
}
