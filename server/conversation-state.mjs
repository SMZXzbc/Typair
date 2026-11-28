/** Per-account list state and history cutoff. Shared messages are never deleted. */
export function createConversationState({ db, query, all, run, transaction, fail, readBody, requireConversation, notifyUsers, ok }) {
  db.exec(`CREATE TABLE IF NOT EXISTS conversation_state (
    conversation_id TEXT NOT NULL REFERENCES conversations(id), user_id TEXT NOT NULL REFERENCES users(id),
    hidden INTEGER NOT NULL DEFAULT 0, hidden_after_seq INTEGER NOT NULL DEFAULT 0,
    cleared_seq INTEGER NOT NULL DEFAULT 0, clear_version INTEGER NOT NULL DEFAULT 0, marked_unread INTEGER NOT NULL DEFAULT 0, unread_version INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(conversation_id,user_id));
    CREATE TABLE IF NOT EXISTS conversation_list_actions (
    user_id TEXT NOT NULL REFERENCES users(id), client_key TEXT NOT NULL,
    conversation_id TEXT NOT NULL REFERENCES conversations(id), action TEXT NOT NULL, result TEXT NOT NULL,
    PRIMARY KEY(user_id,client_key));`);
  if (!all('PRAGMA table_info(conversation_state)').some(column => column.name === 'clear_version')) db.exec('ALTER TABLE conversation_state ADD COLUMN clear_version INTEGER NOT NULL DEFAULT 0');
  if (!all('PRAGMA table_info(conversation_state)').some(column => column.name === 'unread_version')) db.exec('ALTER TABLE conversation_state ADD COLUMN unread_version INTEGER NOT NULL DEFAULT 0');
  const latest = id => query('SELECT COALESCE(MAX(seq),0) AS n FROM messages WHERE conversation_id=?', id).n;
  const saved = (id, user) => query('SELECT * FROM conversation_state WHERE conversation_id=? AND user_id=?', id, user);
  const floor = (id, user) => saved(id, user)?.cleared_seq ?? 0;
  function state(id, user) {
    const row = saved(id, user);
    return { hidden: Boolean(row?.hidden && latest(id) <= row.hidden_after_seq), markedUnread: Boolean(row?.marked_unread), unreadVersion: row?.unread_version ?? 0, clearBeforeSequence: row?.cleared_seq ?? 0, clearVersion: row?.clear_version ?? 0 };
  }
  function visible(row, user) { return Boolean(row && row.seq > floor(row.conversation_id, user)); }
  function unread(id, user) {
    const count = query('SELECT COUNT(*) AS n FROM messages WHERE conversation_id=? AND sender_id<>? AND seq>MAX(?,COALESCE((SELECT last_seq FROM social_reads WHERE conversation_id=? AND user_id=?),0))', id, user, floor(id, user), id, user).n;
    return Math.max(count, saved(id, user)?.marked_unread ? 1 : 0);
  }
  function read(id, user, version = null) {
    if (version === null) run('UPDATE conversation_state SET marked_unread=0,hidden=0 WHERE conversation_id=? AND user_id=?', id, user);
    else run('UPDATE conversation_state SET hidden=CASE WHEN unread_version=? THEN 0 ELSE hidden END,marked_unread=CASE WHEN unread_version=? THEN 0 ELSE marked_unread END WHERE conversation_id=? AND user_id=?', version, version, id, user);
  }
  async function route(request, response, url, user) {
    const match = /^\/api\/conversations\/([^/]+)\/list-action$/.exec(url.pathname);
    if (!match || request.method !== 'POST') return false;
    const body = await readBody(request), id = match[1]; requireConversation(id, user);
    const action = body.action, key = body.clientKey;
    if (!['unread', 'read', 'hide', 'delete', 'show'].includes(action) || typeof key !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(key)) fail(400, 'VALIDATION', '会话操作无效');
    const old = query('SELECT * FROM conversation_list_actions WHERE user_id=? AND client_key=?', user, key);
    if (old) {
      if (old.conversation_id !== id || old.action !== action) fail(409, 'IDEMPOTENCY_CONFLICT', '操作标识已用于其他内容');
      ok(response, JSON.parse(old.result)); return true;
    }
    const result = transaction(() => {
      run('INSERT OR IGNORE INTO conversation_state(conversation_id,user_id) VALUES(?,?)', id, user);
      const seq = latest(id);
      if (action === 'unread') run('UPDATE conversation_state SET marked_unread=1,unread_version=unread_version+1 WHERE conversation_id=? AND user_id=?', id, user);
      if (action === 'show' || action === 'read') run('UPDATE conversation_state SET hidden=0 WHERE conversation_id=? AND user_id=?', id, user);
      if (action === 'read' || action === 'delete') {
        run('INSERT INTO social_reads VALUES(?,?,?) ON CONFLICT(conversation_id,user_id) DO UPDATE SET last_seq=MAX(last_seq,excluded.last_seq)', id, user, seq);
        run('UPDATE conversation_state SET marked_unread=0 WHERE conversation_id=? AND user_id=?', id, user);
      }
      if (action === 'hide' || action === 'delete') run('UPDATE conversation_state SET hidden=1,hidden_after_seq=?,unread_version=unread_version+1 WHERE conversation_id=? AND user_id=?', seq, id, user);
      if (action === 'delete') run('UPDATE conversation_state SET cleared_seq=MAX(cleared_seq,?),clear_version=clear_version+1 WHERE conversation_id=? AND user_id=?', seq, id, user);
      const value = { conversationId: id, action, ...state(id, user) };
      run('INSERT INTO conversation_list_actions VALUES(?,?,?,?,?)', user, key, id, action, JSON.stringify(value));
      return value;
    });
    notifyUsers([user], 'conversation.list-changed', result); notifyUsers([user]);
    ok(response, result); return true;
  }
  const forUser = user => all("SELECT s.conversation_id FROM conversation_state s JOIN conversations c ON c.id=s.conversation_id WHERE s.user_id=? AND c.type='friend'",user).map(row => ({conversationId:row.conversation_id,...state(row.conversation_id,user)}));
  return { floor, state, visible, unread, read, route, forUser };
}
