import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID } from 'node:crypto';

// A separate in-memory database: even a backup taken during a conversation
// cannot contain a new room, its membership, messages, media or reactions.
export function createPrivateRooms(ctx, options = {}) {
  const leaseMs = options.roomLeaseMs ?? 60_000;
  const inviteMs = options.roomInviteMs ?? 10 * 60_000;
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY; PRAGMA secure_delete=ON');
  for (const name of ['users', 'conversations', 'members', 'messages', 'chat_media', 'chat_reactions', 'chat_sticker_interactions', 'chat_expressions', 'chat_codewords', 'chat_codeword_acceptances', 'chat_mutations']) {
    db.exec(ctx.db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(name).sql);
  }
  const query = (sql, ...args) => /\bchat_preferences\b/.test(sql) ? ctx.query(sql, ...args) : db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const transaction = fn => { db.exec('BEGIN'); try { const value = fn(); db.exec('COMMIT'); return value; } catch (error) { db.exec('ROLLBACK'); throw error; } };
  const rooms = new Map(), codes = new Map(), attempts = new Map();
  const isRoom = id => typeof id === 'string' && id.startsWith('room-');
  const alias = (value, fallback) => {
    if (value === undefined || value === '') return fallback;
    if (typeof value !== 'string' || value.trim().length > 20 || /[\u0000-\u001f\u007f]/u.test(value)) ctx.fail(400, 'VALIDATION', '本次称呼最多20字，不能包含换行');
    return value.trim() || fallback;
  };
  const members = id => [...(rooms.get(id)?.participants.keys() || [])];
  const expiry = room => Math.min(room.hardExpiresAt, ...[...room.participants.values()].map(person => person.deadline));
  function find(id) {
    const room = rooms.get(id);
    if (!room) ctx.fail(410, 'ROOM_ENDED', '本次房间已结束，内容不再保留');
    if (Date.now() >= expiry(room)) { end(id, 'expired'); ctx.fail(410, 'ROOM_ENDED', '本次房间已到期，内容已清除'); }
    return room;
  }
  function requireRoom(id, userId) {
    const room = find(id);
    if (!room.participants.has(userId)) ctx.fail(404, 'NOT_FOUND', '房间不存在或你无权访问');
    return query('SELECT * FROM conversations WHERE id=?', id);
  }
  function seed(userId) {
    run('INSERT OR IGNORE INTO users(id,username,nickname,avatar,password_hash,password_salt,created_at) VALUES(?,?,?,?,?,?,?)', userId, userId, '房间参与者', '✦', '', '', new Date().toISOString());
  }
  function snapshot(id, userId) {
    const room = find(id), person = room.participants.get(userId), pending = room.requests.get(userId);
    if (!person && !pending) ctx.fail(404, 'NOT_FOUND', '房间不存在或你无权访问');
    const peer = person && [...room.participants].find(([other]) => other !== userId);
    const peerUser = peer ? { id: peer[0], nickname: peer[1].alias, username: '', avatar: '✦', animations: true, writingStyle: ctx.appearance(peer[0]) } : null;
    const last = person ? query('SELECT * FROM messages WHERE conversation_id=? ORDER BY seq DESC LIMIT 1', id) : null;
    return { id, type: 'room', status: 'active', title: pending ? '等待房主确认' : peerUser?.nickname || '等待对方加入', peer: peerUser,
      selfAlias: person?.alias || pending.alias, owner: room.creatorId === userId, admission: person ? 'member' : 'pending',
      inviteCode: room.creatorId === userId && room.participants.size === 1 && Date.now() < room.inviteExpiresAt ? room.inviteCode : null,
      inviteExpiresAt: room.inviteExpiresAt, expiresAt: Math.min(expiry(room), pending?.deadline ?? Infinity), leaseMs, roomVersion: room.version,
      requests: room.creatorId === userId ? [...room.requests].map(([userId, request]) => ({ id: request.id, nickname: request.alias, expiresAt: request.deadline })) : [],
      lastMessage: last ? ctx.messageOf(last, userId) : null, createdAt: room.createdAt, unreadCount: 0 };
  }
  function notify(room) { ctx.notifyUsers([...room.participants.keys(), ...room.requests.keys()], 'room.updated', { conversationId: room.id }); }
  function cancelRequest(room, userId) {
    room.requests.delete(userId); ++room.version;
    ctx.notifyUsers([userId], 'room.ended', {conversationId:room.id,reason:'cancelled'}); notify(room);
  }
  function end(id, reason = 'ended') {
    const room = rooms.get(id); if (!room) return;
    const observers = [...room.participants.keys(), ...room.requests.keys()];
    // Revoke access before notifying or servicing any subsequent request.
    rooms.delete(id); codes.delete(room.inviteCode);
    transaction(() => {
      run('DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM messages WHERE conversation_id=?)', id);
      run('DELETE FROM chat_sticker_interactions WHERE message_id IN (SELECT id FROM messages WHERE conversation_id=?)', id);
      run('DELETE FROM chat_media WHERE conversation_id=?', id);
      run('DELETE FROM chat_codeword_acceptances WHERE codeword_id IN (SELECT id FROM chat_codewords WHERE conversation_id=?)', id);
      run('DELETE FROM chat_mutations WHERE entity_id IN (SELECT id FROM chat_expressions WHERE conversation_id=? UNION SELECT id FROM chat_codewords WHERE conversation_id=?)', id, id);
      run('DELETE FROM chat_codewords WHERE conversation_id=?', id); run('DELETE FROM chat_expressions WHERE conversation_id=?', id);
      run('DELETE FROM messages WHERE conversation_id=?', id); run('DELETE FROM members WHERE conversation_id=?', id); run('DELETE FROM conversations WHERE id=?', id);
      run('DELETE FROM users WHERE id NOT IN (SELECT user_id FROM members)');
    });
    ctx.clearRoom(id);
    ctx.notifyUsers(observers, 'room.ended', { conversationId: id, reason });
    ctx.notifyUsers(observers);
  }
  function renew(id, userId) {
    if (!isRoom(id)) return null;
    const room = find(id); requireRoom(id, userId);
    room.participants.get(userId).deadline = Date.now() + leaseMs;
    ++room.version;
    return { roomExpiresAt: expiry(room), roomLeaseMs: leaseMs, roomVersion:room.version };
  }
  function list(userId) {
    sweep();
    return [...rooms.values()].filter(room => room.participants.has(userId) || room.requests.has(userId)).map(room => snapshot(room.id, userId));
  }
  function quota(id, bytes = 0) {
    find(id);
    if (query('SELECT COUNT(*) AS n FROM messages WHERE conversation_id=?', id).n >= 2000) ctx.fail(429, 'ROOM_LIMIT', '本次内容已达上限，请结束后创建新房间');
    if (query('SELECT COALESCE(SUM(size),0) AS n FROM chat_media WHERE conversation_id=?', id).n + bytes > 32 * 1024 * 1024 || query('SELECT COALESCE(SUM(size),0) AS n FROM chat_media').n + bytes > 128 * 1024 * 1024) ctx.fail(429, 'ROOM_MEDIA_LIMIT', '临时附件空间已满，请移除未发送附件或稍后重试');
  }
  function sweep() {
    const time = Date.now();
    for (const room of [...rooms.values()]) {
      if (time >= expiry(room)) { end(room.id, 'expired'); continue; }
      for (const [userId, request] of room.requests) if (time >= request.deadline) { room.requests.delete(userId); ++room.version; ctx.notifyUsers([userId], 'room.ended', { conversationId: room.id, reason: 'request-expired' }); notify(room); }
      if (room.participants.size === 1 && time >= room.inviteExpiresAt) end(room.id, 'invite-expired');
    }
    for (const [key, attempt] of attempts) if (time - attempt.at >= 60_000) attempts.delete(key);
  }
  async function route(request, response, url, userId) {
    const path = url.pathname, method = request.method;
    if (method === 'POST' && path === '/api/rooms') {
      const body = await ctx.readBody(request);
      if(body.privacyVersion!==1)ctx.fail(409,'UPGRADE_REQUIRED','请更新客户端后使用临时房间，旧版客户端无法正确清理本次内容');
      sweep();
      if (list(userId).length >= 3 || rooms.size >= 128) ctx.fail(429, 'ROOM_LIMIT', '进行中的房间过多，请先结束一间');
      let code; do { code = String(randomBytes(4).readUInt32BE() % 900000 + 100000); } while (codes.has(code));
      const id = 'room-' + randomUUID(), time = Date.now(), createdAt = new Date(time).toISOString();
      const room = { id, creatorId: userId, inviteCode: code, inviteExpiresAt: time + inviteMs, hardExpiresAt: time + 24 * 60 * 60_000, createdAt, participants: new Map([[userId, { alias: alias(body.alias, '房主'), deadline: time + leaseMs }]]), requests: new Map(), version: 1 };
      seed(userId); transaction(() => { run("INSERT INTO conversations(id,type,invite_code,created_at) VALUES(?,'room',?,?)", id, code, createdAt); run('INSERT INTO members VALUES(?,?,?)', id, userId, createdAt); });
      rooms.set(id, room); codes.set(code, id); notify(room); ctx.ok(response, snapshot(id, userId), 201); return true;
    }
    if (method === 'POST' && path === '/api/rooms/join') {
      const body = await ctx.readBody(request), code = body.inviteCode;
      if(body.privacyVersion!==1)ctx.fail(409,'UPGRADE_REQUIRED','请更新客户端后使用临时房间，旧版客户端无法正确清理本次内容');
      if (typeof code !== 'string' || !/^\d{6}$/.test(code)) ctx.fail(400, 'VALIDATION', '请输入六位数字邀请码');
      const previous = attempts.get(userId), count = previous && Date.now() - previous.at < 60_000 ? previous.count + 1 : 1;
      attempts.set(userId, { count, at: previous?.at && Date.now() - previous.at < 60_000 ? previous.at : Date.now() });
      if (count > 10) ctx.fail(429, 'TRY_LATER', '尝试次数较多，请一分钟后重试');
      sweep(); const room = rooms.get(codes.get(code));
      if (!room || Date.now() >= room.inviteExpiresAt || room.participants.size >= 2) ctx.fail(404, 'INVITE_INVALID', '邀请码已失效或不可用');
      for(const other of room.participants.keys())if(other!==userId)ctx.requirePair?.(userId,other);
      if (!room.participants.has(userId) && !room.requests.has(userId)) {
        if (room.requests.size >= 3 || list(userId).length >= 3) ctx.fail(429, 'ROOM_LIMIT', '当前申请较多，请稍后再试');
        room.requests.set(userId, { id: randomUUID(), alias: alias(body.alias, '来客'), deadline: Date.now() + leaseMs }); ++room.version;
      }
      notify(room); ctx.ok(response, snapshot(room.id, userId)); return true;
    }
    const match = /^\/api\/conversations\/(room-[^/]+)(?:\/(admission|end))?$/.exec(path);
    if (!match) return false;
    const [, id, sub] = match;
    if (sub === 'end' && method === 'POST') {
      await ctx.readBody(request);
      if (rooms.has(id)) { const room = find(id); if (!room.participants.has(userId) && !room.requests.has(userId)) ctx.fail(404, 'NOT_FOUND', '房间不存在或你无权访问'); if(room.participants.has(userId))end(id);else cancelRequest(room,userId); }
      ctx.ok(response, { ok: true, conversationId: id, status: 'ended' }); return true;
    }
    if (sub === 'admission' && method === 'POST') {
      const body = await ctx.readBody(request), room = find(id);
      if (room.creatorId !== userId) ctx.fail(403, 'NOT_OWNER', '由房主确认来访者');
      const selected = [...room.requests].find(([, item]) => item.id === body.requestId);
      if (!selected || Date.now() >= selected[1].deadline || typeof body.accepted !== 'boolean') ctx.fail(409, 'REQUEST_EXPIRED', '这条加入申请已失效');
      const [guestId, guest] = selected; room.requests.delete(guestId);
      if (body.accepted) {
        for(const other of room.participants.keys())ctx.requirePair?.(other,guestId);
        if (room.participants.size >= 2) ctx.fail(409, 'ROOM_FULL', '房间已满');
        seed(guestId); run('INSERT INTO members VALUES(?,?,?)', id, guestId, new Date().toISOString());
        room.participants.set(guestId, { alias: guest.alias, deadline: Date.now() + leaseMs });
        codes.delete(room.inviteCode); run('UPDATE conversations SET invite_code=NULL WHERE id=?', id);
        for (const other of room.requests.keys()) ctx.notifyUsers([other], 'room.ended', { conversationId: id, reason: 'declined' });
        room.requests.clear();
      } else ctx.notifyUsers([guestId], 'room.ended', { conversationId: id, reason: 'declined' });
      ++room.version; notify(room); ctx.ok(response, snapshot(id, userId)); return true;
    }
    if (!sub && method === 'GET') {
      const conversation = snapshot(id, userId), rows = conversation.admission === 'pending' ? [] : all('SELECT m.* FROM messages m WHERE conversation_id=? AND NOT EXISTS(SELECT 1 FROM messages newer WHERE newer.conversation_id=m.conversation_id AND newer.sender_id=m.sender_id AND newer.seq>m.seq) ORDER BY seq', id);
      ctx.ok(response, { conversation, lastMessages: rows.map(row => ctx.messageOf(row, userId)) }); return true;
    }
    return false;
  }
  return { db, query, all, run, transaction, isRoom, requireRoom, members, snapshot, list, renew, end, quota, sweep, route,
    active: id => rooms.has(id), ownsMedia: id => !!query('SELECT 1 FROM chat_media WHERE id=?', id),
    endForUser(userId) { for (const room of [...rooms.values()]) if (room.participants.has(userId)) end(room.id); else if(room.requests.has(userId))cancelRequest(room,userId); },
    endPair(a,b){for(const room of [...rooms.values()])if((room.participants.has(a)||room.requests.has(a))&&(room.participants.has(b)||room.requests.has(b)))end(room.id,'blocked');},
    close: () => { rooms.clear(); codes.clear(); attempts.clear(); db.close(); },
    listState: { floor: () => 0, visible: row => Boolean(row) } };
}
