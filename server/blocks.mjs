const DAY_MS = 24 * 60 * 60 * 1000;

export function createBlocks({ db, query, all, run, transaction, fail, readBody, ok, getUser,
  authenticate, requireCommunication, onChange }) {
  // Keep the existing table so blocks survive an upgrade.
  db.exec(`CREATE TABLE IF NOT EXISTS safety_blocks (
    owner_id TEXT NOT NULL REFERENCES users(id), target_id TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL, PRIMARY KEY(owner_id,target_id), CHECK(owner_id<>target_id));
    CREATE TABLE IF NOT EXISTS block_rate_limits (
    owner_id TEXT NOT NULL REFERENCES users(id), changed_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS block_rate_limits_owner ON block_rate_limits(owner_id, changed_at);`);

  const blocked = (a, b) => Boolean(query(
    'SELECT 1 FROM safety_blocks WHERE (owner_id=? AND target_id=?) OR (owner_id=? AND target_id=?)', a, b, b, a));
  function requirePair(a, b) {
    if (blocked(a, b)) fail(403, 'COMMUNICATION_BLOCKED', '当前无法与此用户交流');
  }
  function requireRequest(request, userId) {
    if (request.method === 'GET') return;
    const path = new URL(request.url, 'http://local').pathname;
    const match = /^\/api\/conversations\/([^/]+)\/(messages|draft|media|expressions|codewords|live-reaction|paper-knock|same-page-invites)(?:\/|$)/.exec(path);
    if (match) requireCommunication(match[1], userId);
  }
  async function route(request, response, url, auth) {
    if (url.pathname !== '/api/safety/blocks') return false;
    const { userId } = auth;
    if (request.method === 'GET') {
      const blocks = all('SELECT target_id,created_at FROM safety_blocks WHERE owner_id=? ORDER BY created_at DESC', userId)
        .map(row => {
          const { id, username, nickname, avatar } = getUser(row.target_id, userId);
          return { user: { id, username, nickname, avatar }, createdAt: row.created_at };
        });
      ok(response, { blocks }); return true;
    }
    if (request.method !== 'POST') return false;
    const body = await readBody(request);
    authenticate(request);
    const target = typeof body.userId === 'string' ? body.userId.trim() : '';
    if (!target || target.length > 128 || target === userId || typeof body.blocked !== 'boolean') {
      fail(400, 'VALIDATION', '请选择其他用户及有效的拉黑状态');
    }
    if (!query('SELECT 1 FROM users WHERE id=?', target)) fail(404, 'USER_NOT_FOUND', '用户不存在');
    const changed = transaction(() => {
      const previous = Boolean(query('SELECT 1 FROM safety_blocks WHERE owner_id=? AND target_id=?', userId, target));
      if (previous === body.blocked) return false;
      const now = Date.now();
      if (query('SELECT COUNT(*) AS n FROM block_rate_limits WHERE owner_id=? AND changed_at>?', userId, now - DAY_MS).n >= 200) {
        fail(429, 'BLOCK_RATE_LIMIT', '今日操作较多，请稍后再试');
      }
      if (body.blocked) {
        if (query('SELECT COUNT(*) AS n FROM safety_blocks WHERE owner_id=?', userId).n >= 500) {
          fail(429, 'BLOCK_LIMIT', '拉黑列表已达上限');
        }
        run('INSERT INTO safety_blocks VALUES(?,?,?)', userId, target, new Date(now).toISOString());
        run("UPDATE friend_requests SET status='rejected' WHERE status='pending' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))", userId, target, target, userId);
        run("UPDATE same_page_invites SET status='expired' WHERE status IN ('pending','accepted','ignored') AND ((sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?))", userId, target, target, userId);
      } else {
        run('DELETE FROM safety_blocks WHERE owner_id=? AND target_id=?', userId, target);
      }
      run('INSERT INTO block_rate_limits VALUES(?,?)', userId, now);
      return true;
    });
    if (changed) onChange(userId, target, body.blocked);
    ok(response, { ok: true, blocked: body.blocked }); return true;
  }
  function sweep() {
    run('DELETE FROM block_rate_limits WHERE changed_at<=?', Date.now() - DAY_MS);
  }
  function remove(userId) {
    run('DELETE FROM safety_blocks WHERE owner_id=? OR target_id=?', userId, userId);
    run('DELETE FROM block_rate_limits WHERE owner_id=?', userId);
  }
  sweep();
  return { blocked, requirePair, requireRequest, route, remove, sweep };
}
