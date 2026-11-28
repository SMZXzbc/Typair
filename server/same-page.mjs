import { randomUUID } from 'node:crypto';

// Invitations are recoverable metadata. Knocks are short-lived, never messages.
export function createSamePage(ctx, options = {}) {
  const { db, query, all, run, fail, readBody, ok, requireConversation, memberIds,
    notifyUsers, liveConnections, presenceFor, sendEvent, getUser } = ctx;
  const now = options.samePageNow || Date.now;
  const inviteTtl = options.inviteTtlMs ?? 120_000;
  const inviteCooldown = options.inviteCooldownMs ?? 60_000;
  const knockCooldown = options.knockCooldownMs ?? 4_000;
  const knocks = new Map();
  db.exec(`
    CREATE TABLE IF NOT EXISTS same_page_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      invite_alerts INTEGER NOT NULL DEFAULT 1, knocks_enabled INTEGER NOT NULL DEFAULT 1,
      knock_haptics INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS same_page_invites (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_key TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','accepted','ignored','expired')),
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
      UNIQUE(sender_id,client_key)
    );
    CREATE INDEX IF NOT EXISTS same_page_inbox ON same_page_invites(recipient_id,status,expires_at);
    CREATE INDEX IF NOT EXISTS same_page_outbox ON same_page_invites(sender_id,created_at);
  `);
  function preferences(userId) {
    const row = query('SELECT * FROM same_page_preferences WHERE user_id=?', userId);
    return { inviteAlerts: row?.invite_alerts !== 0, knocksEnabled: row?.knocks_enabled !== 0, knockHaptics: row?.knock_haptics !== 0 };
  }
  function invitation(row, userId) {
    return { id: row.id, conversationId: row.conversation_id, from: getUser(row.sender_id),
      to: getUser(row.recipient_id), status: row.sender_id === userId && row.status === 'ignored' ? 'pending' : row.status,
      createdAt: row.created_at, expiresAt: row.expires_at };
  }
  function snapshot(userId) {
    const time = now();
    return { preferences: preferences(userId),
      incoming: all("SELECT * FROM same_page_invites WHERE recipient_id=? AND status='pending' AND expires_at>? ORDER BY created_at DESC LIMIT 20", userId, time).map(row => invitation(row, userId)),
      outgoing: all("SELECT * FROM same_page_invites WHERE sender_id=? AND expires_at>? AND status IN ('pending','accepted','ignored') ORDER BY created_at DESC LIMIT 20", userId, time).map(row => invitation(row, userId)) };
  }
  function keyOf(value) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(value)) fail(400, 'VALIDATION', '互动标识无效');
    return value;
  }
  function friend(id, userId) {
    const row = requireConversation(id, userId);
    ctx.requireCommunication?.(id,userId);
    if (row.type !== 'friend' || row.status !== 'active') fail(400, 'FRIEND_ONLY', '同页邀请仅用于好友聊天');
    const peerId = memberIds(id).find(id => id !== userId);
    if (peerId && ctx.isClosed?.(peerId)) fail(404, 'NOT_FOUND', '好友账号暂不可用');
    if (!peerId || !query('SELECT 1 FROM friendships WHERE (low_id=? AND high_id=?) OR (low_id=? AND high_id=?)', userId, peerId, peerId, userId)) fail(403, 'FRIEND_ONLY', '请先成为好友');
    return peerId;
  }
  async function route(request, response, url, userId) {
    const path = url.pathname, method = request.method;
    if (path === '/api/same-page' && method === 'GET') { ok(response, snapshot(userId)); return true; }
    if (path === '/api/same-page/preferences' && method === 'POST') {
      const body = await readBody(request), previous = preferences(userId);
      for (const key of Object.keys(body)) if (!Object.hasOwn(previous, key) || typeof body[key] !== 'boolean') fail(400, 'VALIDATION', '互动设置无效');
      const value = { ...previous, ...body };
      run('INSERT INTO same_page_preferences VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET invite_alerts=excluded.invite_alerts,knocks_enabled=excluded.knocks_enabled,knock_haptics=excluded.knock_haptics', userId, +value.inviteAlerts, +value.knocksEnabled, +value.knockHaptics);
      notifyUsers([userId], 'same-page.changed'); ok(response, value); return true;
    }
    const create = /^\/api\/conversations\/([^/]+)\/same-page-invites$/.exec(path);
    if (create && method === 'POST') {
      const peerId = friend(create[1], userId), body = await readBody(request), key = keyOf(body.clientKey), time = now();
      friend(create[1],userId);
      const duplicate = query('SELECT * FROM same_page_invites WHERE sender_id=? AND client_key=?', userId, key);
      if (duplicate) {
        if (duplicate.conversation_id !== create[1]) fail(409, 'IDEMPOTENCY_CONFLICT', '这次邀请已用于另一段聊天');
        ok(response, invitation({ ...duplicate, status: duplicate.expires_at <= time ? 'expired' : duplicate.status }, userId)); return true;
      }
      const last = query('SELECT created_at FROM same_page_invites WHERE sender_id=? AND recipient_id=? ORDER BY created_at DESC LIMIT 1', userId, peerId);
      if (last && time - last.created_at < inviteCooldown) fail(429, 'INVITE_COOLDOWN', '邀请已送达，稍后再邀请，让对方从容回应');
      if (query('SELECT COUNT(*) AS n FROM same_page_invites WHERE sender_id=? AND created_at>?', userId, time - 600_000).n >= 5) fail(429, 'INVITE_LIMIT', '邀请有些频繁，请稍后再试');
      const pending = query("SELECT id FROM same_page_invites WHERE conversation_id=? AND status='pending' AND expires_at>? LIMIT 1", create[1], time);
      if (pending) fail(409, 'INVITE_PENDING', '你们之间已有一份同页邀请，请先查看');
      const row = { id: randomUUID(), conversation_id: create[1], sender_id: userId, recipient_id: peerId, client_key: key, status: 'pending', created_at: time, expires_at: time + inviteTtl };
      run('INSERT INTO same_page_invites VALUES(?,?,?,?,?,?,?,?)', ...Object.values(row));
      notifyUsers([userId, peerId], 'same-page.changed'); ok(response, invitation(row, userId), 201); return true;
    }
    const answer = /^\/api\/same-page\/invitations\/([^/]+)\/(accept|ignore)$/.exec(path);
    if (answer && method === 'POST') {
      await readBody(request);
      const row = query('SELECT * FROM same_page_invites WHERE id=? AND recipient_id=?', answer[1], userId);
      if (!row) fail(404, 'NOT_FOUND', '邀请不存在或你无权处理');
      friend(row.conversation_id, userId);
      if (row.expires_at <= now()) fail(410, 'INVITE_EXPIRED', '邀请已到期，可以在好友聊天中重新邀请');
      const status = answer[2] === 'accept' ? 'accepted' : 'ignored';
      if (row.status !== 'pending' && row.status !== status) fail(409, 'INVITE_RESOLVED', '邀请已处理');
      if (row.status === 'pending') {
        run('UPDATE same_page_invites SET status=? WHERE id=? AND status=\'pending\'', status, row.id);
        // Ignoring is private; the sender sees no rejection or extra event.
        notifyUsers(status === 'accepted' ? [row.sender_id, userId] : [userId], 'same-page.changed');
      }
      ok(response, { conversationId: row.conversation_id, status }); return true;
    }
    const knock = /^\/api\/conversations\/([^/]+)\/paper-knock$/.exec(path);
    if (knock && method === 'POST') {
      const id = knock[1], row = requireConversation(id, userId), body = await readBody(request);
      ctx.requireCommunication?.(id,userId);
      const point = body.point === undefined ? {x:.5,y:.62} : body.point;
      if (!point || typeof point !== 'object' || !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x<0 || point.x>1 || point.y<0 || point.y>1) fail(400,'VALIDATION','星光位置无效');
      const key = keyOf(body.clientKey), time = now();
      const mine = liveConnections(id, userId).find(c => c.clientId === body.clientId);
      if (row.status !== 'active' || !mine || !presenceFor(id, userId).bothPresent) fail(409, 'NOT_TOGETHER', '双方同页时才能送出星光');
      const ids = memberIds(id), peerId = ids.find(id => id !== userId);
      if (!preferences(userId).knocksEnabled || !peerId || !preferences(peerId).knocksEnabled) fail(409, 'KNOCK_DISABLED', '纸页星光暂不可用');
      const previous = knocks.get(`${id}:${userId}`);
      if (previous?.key === key) { ok(response, { ok: true }); return true; }
      if (previous && time - previous.at < knockCooldown) fail(429, 'KNOCK_COOLDOWN', '轻轻一下就好，稍等片刻');
      knocks.set(`${id}:${userId}`, { key, at: time });
      const data = { conversationId: id, userId, eventId: randomUUID(), createdAt: new Date(time).toISOString(), point:{x:point.x,y:point.y} };
      for (const connection of liveConnections(id, peerId)) sendEvent(connection, 'paper.knock', data);
      ok(response, { ok: true }); return true;
    }
    return false;
  }
  function sweep() {
    const time = now();
    const expired = all("SELECT sender_id,recipient_id FROM same_page_invites WHERE status='pending' AND expires_at<=?", time);
    run("UPDATE same_page_invites SET status='expired' WHERE status IN ('pending','ignored') AND expires_at<=?", time);
    run('DELETE FROM same_page_invites WHERE created_at<?', time - 86_400_000);
    for (const [key, value] of knocks) if (time - value.at > 60_000) knocks.delete(key);
    if (expired.length) notifyUsers([...new Set(expired.flatMap(row => [row.sender_id, row.recipient_id]))], 'same-page.changed');
  }
  function forgetRoom(id) { for (const key of knocks.keys()) if (key.startsWith(`${id}:`)) knocks.delete(key); }
  return { route, snapshot, sweep, forgetRoom };
}
