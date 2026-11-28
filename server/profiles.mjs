import { randomUUID } from 'node:crypto';
import { sanitizeImage, imageVariant } from './images.mjs';
import { createChatCalendar } from './chat-calendar.mjs';

const parse = (s, fallback = {}) => { try { return JSON.parse(s); } catch { return fallback; } };
const visibilityKeys = ['gender', 'age', 'school', 'region', 'occupation', 'bio', 'interests', 'chatPreferences', 'status', 'topics', 'cover', 'online'];
const MAX_INTERESTS = 5;
const MAX_CHAT_PREFERENCES = 60;
const defaultDisplay = () => ({ gender: true, age: true, school: false, region: false, occupation: false, interests: true });
const defaultProfile = () => ({ presenceMode: 'online', avatarMediaId: '', coverMediaId: '', gender: '', birthday: '', age: null, school: '', region: '', occupation: '', display: defaultDisplay(), bio: '', interests: [], chatPreferences: '', status: { text: '', availability: 'available', expiresAt: null }, visibility: Object.fromEntries(visibilityKeys.map(k => [k, 'friends'])), topics: [] });
// Calendar dates stay in China standard time; full birthdays are owner-only.
const calendarToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const birthdayAge = (birthday, today = calendarToday()) => Number(today.slice(0, 4)) - Number(birthday.slice(0, 4)) - Number(today.slice(5) < birthday.slice(5));

export function createProfiles(ctx) {
  const { db, query, all, run, transaction, fail, readBody, ok, headers, notifyUsers, requireConversation, conversationOf, isOnline } = ctx;
  const now = () => new Date().toISOString();
  const isFriend = (a, b) => a !== b && Boolean(query('SELECT 1 FROM friendships WHERE pair_key=?', [a, b].sort().join(':')));
  const friendIds = id => all('SELECT low_id,high_id FROM friendships WHERE low_id=? OR high_id=?', id, id).map(r => r.low_id === id ? r.high_id : r.low_id);
  const chatCalendar = createChatCalendar({db,all,isFriend});
  const profileData = id => {
    const defaults = defaultProfile(), saved = parse(query('SELECT data FROM social_profiles WHERE user_id=?', id)?.data);
    return { ...defaults, ...saved, visibility: { ...defaults.visibility, ...saved.visibility }, display: { ...defaults.display, ...saved.display } };
  };
  const basicUser = id => {
    if(query('SELECT 1 FROM closed_accounts WHERE user_id=?',id)) return {id,username:'',nickname:'已注销用户',avatar:'◌',animations:true,avatarMediaId:''};
    const u = query('SELECT id,username,nickname,avatar,animations FROM users WHERE id=?', id);
    return u ? { ...u, animations: Boolean(u.animations), avatarMediaId: profileData(id).avatarMediaId } : null;
  };
  function checkText(value, label, max = 4000, required = false) {
    if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(400, 'VALIDATION', `${label}无效或过长`);
    return value;
  }
  function stringArray(value, label, max = 20) {
    if (!Array.isArray(value) || value.length > max || value.some(x => typeof x !== 'string' || x.length > 128)) fail(400, 'VALIDATION', `${label}无效`);
    return [...new Set(value)];
  }
  function expires(value, required = false) {
    if (value === undefined || value === null || value === '') { if (required) fail(400, 'VALIDATION', '请选择有效结束时间'); return null; }
    if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) fail(400, 'VALIDATION', '结束时间无效');
    return new Date(value).toISOString();
  }
  function maySeeField(owner, viewer, scope) { return owner === viewer || scope === 'public' || (scope === 'friends' && isFriend(owner, viewer)); }
  const onlineFor = (owner, viewer) => {
    const data = profileData(owner);
    if (!maySeeField(owner, viewer, data.visibility.online)) return null;
    return data.presenceMode !== 'invisible' && isOnline(owner);
  };
  // Only this viewer-scoped projection exposes presence. Raw preferences stay owner-only.
  function userFor(owner, viewer) {
    const user = basicUser(owner); if (!user) return null;
    const mode = profileData(owner).presenceMode;
    return { ...user, presence: onlineFor(owner, viewer) === true ? (mode === 'dnd' ? 'dnd' : 'online') : null,
      ...(owner === viewer ? { presenceMode: mode } : {}) };
  }
  function profileOf(owner, viewer, includeCalendar = false) {
    if(query('SELECT 1 FROM closed_accounts WHERE user_id=?',owner)) fail(404,'NOT_FOUND','该账号已注销');
    const user = userFor(owner, viewer);
    if (!user) fail(404, 'NOT_FOUND', '用户不存在');
    const data = profileData(owner), result = { ...data, user, isFriend: isFriend(owner, viewer) };
    if (data.birthday) result.age = birthdayAge(data.birthday);
    if (owner !== viewer) { result.birthday = ''; delete result.presenceMode; }
    for (const key of visibilityKeys) {
      if (key === 'online' || key === 'cover') continue;
      if (!maySeeField(owner, viewer, data.visibility[key])) result[key] = key === 'age' ? null : ['interests', 'topics'].includes(key) ? [] : key === 'status' ? { text: '', availability: 'available', expiresAt: null } : '';
    }
    for (const [key, shown] of Object.entries(data.display)) {
      if (owner !== viewer && !shown) result[key] = key === 'age' ? null : key === 'interests' ? [] : '';
    }
    if (!maySeeField(owner, viewer, data.visibility.cover)) result.coverMediaId = '';
    if (result.status?.expiresAt && Date.parse(result.status.expiresAt) <= Date.now()) result.status = { text: '', availability: 'available', expiresAt: null };
    result.online = onlineFor(owner, viewer);
    if (includeCalendar) result.chatCalendar = chatCalendar(owner, viewer);
    return result;
  }
  function checkOwnedMedia(ids, owner, max = 9) {
    const result = stringArray(ids ?? [], '图片', max);
    for (const id of result) if (!query("SELECT 1 FROM social_media WHERE id=? AND owner_id=? AND purpose IN ('avatar','cover')", id, owner)) fail(400, 'MEDIA_INVALID', '图片不存在或不属于你');
    return result;
  }
  function unreadCount(conversationId, userId) { return ctx.listState.unread(conversationId, userId); }
  function summary(userId) { return { unreadNotifications: 0, unreadMessages: all("SELECT m.conversation_id FROM members m JOIN conversations c ON c.id=m.conversation_id WHERE m.user_id=? AND c.type='friend'", userId).reduce((sum,r)=>sum+(ctx.listState.state(r.conversation_id,userId).hidden ? 0 : unreadCount(r.conversation_id,userId)),0) }; }
  function notifyProfile(id, accessChanged = false, presenceChanged = false) {
    const ids=[id,...friendIds(id),...all('SELECT DISTINCT m2.user_id FROM members m1 JOIN members m2 ON m1.conversation_id=m2.conversation_id WHERE m1.user_id=?',id).map(row=>row.user_id)];
    notifyUsers([...new Set(ids)], 'profile.changed', { userId:id, accessChanged, presenceChanged });
  }
  function locator(value,sender,conversationId) {
    if (!value || value.type!=='topic' || typeof value.id!=='string') fail(400,'REFERENCE_INVALID','引用已不可用');
    const peers=all('SELECT user_id FROM members WHERE conversation_id=? AND user_id<>?',conversationId,sender).map(row=>row.user_id);
    const owner=all('SELECT user_id,data FROM social_profiles').find(row=>parse(row.data).topics?.some(topic=>topic.id===value.id))?.user_id;
    if (!owner || !peers.includes(owner) || !profileOf(owner,sender).topics.some(topic=>topic.id===value.id)) fail(404,'REFERENCE_INVALID','话题不存在或你无权访问');
    return {type:'topic',id:value.id};
  }
  function resolveReference(value,viewer) {
    const ref=typeof value==='string'?parse(value,null):value;if(!ref)return undefined;
    const unavailable={type:ref.type,id:ref.id,itemId:ref.itemId??'',available:false,label:'原内容已不可用',text:'',mediaIds:[]};
    if(ref.type!=='topic')return unavailable;
    const owner=all('SELECT user_id,data FROM social_profiles').find(row=>parse(row.data).topics?.some(topic=>topic.id===ref.id))?.user_id;
    const topic=owner?profileOf(owner,viewer).topics.find(topic=>topic.id===ref.id):null;
    return topic?{...unavailable,available:true,label:'问我这个',text:topic.text}:unavailable;
  }
  function canReadMedia(id,viewer) {
    const media=query('SELECT * FROM social_media WHERE id=?',id);if(!media || !['avatar','cover'].includes(media.purpose))return null;
    if(media.owner_id===viewer)return media;
    for(const row of all('SELECT user_id,data FROM social_profiles')){const data=parse(row.data);if(data.avatarMediaId===id || data.coverMediaId===id && maySeeField(row.user_id,viewer,data.visibility?.cover??'friends'))return media;}
    return null;
  }
  async function route(request, response, url, userId) {
    const path = url.pathname, method = request.method;
    if (!path.startsWith('/api/social/')) return false;
    let match;
    if (method === 'GET' && (match = /^\/api\/social\/profiles\/([^/]+)$/.exec(path))) { ok(response, profileOf(match[1], userId, true)); return true; }
    if (method === 'POST' && path === '/api/social/profile') {
      const body = await readBody(request), previous = profileData(userId), data = { ...previous };
      if (body.presenceMode !== undefined) {
        if (!['online', 'invisible', 'dnd'].includes(body.presenceMode)) fail(400, 'VALIDATION', '在线状态无效');
        data.presenceMode = body.presenceMode;
      }
      for (const key of ['avatarMediaId', 'coverMediaId']) if (body[key] !== undefined) {
        checkText(body[key], '图片标识', 128);
        if (body[key]) checkOwnedMedia([body[key]], userId, 1);
        data[key] = body[key];
      }
      if (body.gender !== undefined) data.gender = checkText(body.gender, '性别', 20);
      if (body.age !== undefined) { if (body.age !== null && (!Number.isInteger(body.age) || body.age < 1 || body.age > 130)) fail(400, 'VALIDATION', '年龄应为1至130岁或不填写'); data.age = body.age; }
      if (body.birthday !== undefined) {
        const value = checkText(body.birthday, '生日', 10), today = calendarToday();
        if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value + 'T00:00:00Z')) || new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) !== value || value > today || birthdayAge(value, today) > 130)) fail(400, 'VALIDATION', '请选择有效生日，不能晚于今天或超过130岁');
        data.birthday = value;
        if (value) data.age = birthdayAge(value, today);
        else if (previous.birthday) data.age = null;
      }
      for (const [key, label, max] of [['bio', '个性签名', 200], ['school', '学校', 80], ['region', '地区', 80], ['occupation', '职业', 40]]) if (body[key] !== undefined) data[key] = checkText(body[key], label, max);
      if (body.chatPreferences !== undefined && body.chatPreferences !== previous.chatPreferences) {
        if (typeof body.chatPreferences !== 'string' || body.chatPreferences.length > MAX_CHAT_PREFERENCES) fail(400, 'VALIDATION', `聊天偏好最多填写 ${MAX_CHAT_PREFERENCES} 字`);
        data.chatPreferences = body.chatPreferences;
      }
      if (body.interests !== undefined) {
        const interests = body.interests;
        const unchanged = Array.isArray(interests) && interests.length === previous.interests.length &&
          interests.every((item, index) => item === previous.interests[index]);
        if (!unchanged) {
          if (Array.isArray(interests) && interests.length > MAX_INTERESTS) fail(400, 'VALIDATION', `最多填写 ${MAX_INTERESTS} 个爱好`);
          data.interests = stringArray(interests, '爱好', MAX_INTERESTS).map(item => checkText(item, '爱好标签', 20, true));
        }
      }
      if (body.display !== undefined) {
        if (!body.display || typeof body.display !== 'object' || Array.isArray(body.display)) fail(400, 'VALIDATION', '标签展示设置无效');
        data.display = { ...previous.display };
        for (const key of Object.keys(defaultDisplay())) if (body.display[key] !== undefined) {
          if (typeof body.display[key] !== 'boolean') fail(400, 'VALIDATION', '标签展示设置应为开关');
          data.display[key] = body.display[key];
        }
      }
      if (body.birthday && !previous.birthday && body.display?.age === undefined) data.display.age = false;
      if (body.visibility !== undefined) {
        if (!body.visibility || typeof body.visibility !== 'object' || Array.isArray(body.visibility)) fail(400, 'VALIDATION', '可见范围无效');
        data.visibility = { ...previous.visibility };
        for (const key of visibilityKeys) if (body.visibility[key] !== undefined) {
          if (!['public', 'friends', 'self'].includes(body.visibility[key])) fail(400, 'VALIDATION', '资料可见范围无效');
          data.visibility[key] = body.visibility[key];
        }
      }
      if (body.status !== undefined) {
        if (!body.status || !['available', 'slow', 'busy', 'dnd'].includes(body.status.availability)) fail(400, 'VALIDATION', '聊天意愿无效');
        data.status = { text: checkText(body.status.text ?? '', '当前状态', 100), availability: body.status.availability, expiresAt: expires(body.status.expiresAt) };
      }
      if (body.topics !== undefined) {
        if (!Array.isArray(body.topics) || body.topics.length > 3) fail(400, 'VALIDATION', '最多设置三个话题');
        data.topics = body.topics.map(t => {
          if (!t || typeof t !== 'object' || Array.isArray(t)) fail(400, 'VALIDATION', '话题内容无效');
          return { id: previous.topics.some(p => p.id === t.id) ? t.id : randomUUID(), text: checkText(t.text, '话题', 100, true) };
        });
        if (new Set(data.topics.map(t => t.id)).size !== data.topics.length) fail(400, 'VALIDATION', '话题不能重复');
      }
      const oldUser = basicUser(userId);
      const nickname = body.nickname === undefined ? oldUser.nickname : checkText(body.nickname, '昵称', 32, true).trim();
      const avatar = body.avatar === undefined ? oldUser.avatar : checkText(body.avatar, '头像文字', 16, true).trim();
      if (body.animations !== undefined && typeof body.animations !== 'boolean') fail(400, 'VALIDATION', '动画设置无效');
      transaction(() => {
        run('UPDATE users SET nickname=?,avatar=?,animations=? WHERE id=?', nickname, avatar, Number(body.animations ?? oldUser.animations), userId);
        run('INSERT INTO social_profiles VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at', userId, JSON.stringify(data), now());
      });
      notifyProfile(userId, true, data.presenceMode !== previous.presenceMode); ok(response, profileOf(userId, userId, true)); return true;
    }
    if (method === 'POST' && path === '/api/social/media') {
      const purpose = url.searchParams.get('purpose') ?? 'avatar';
      if (!['avatar', 'cover'].includes(purpose)) fail(400, 'VALIDATION', '图片用途无效');
      if (!/^image\/(png|jpeg|webp)(?:;|$)/i.test(request.headers['content-type'] ?? '')) fail(415, 'CONTENT_TYPE', '仅支持 PNG、JPEG、WebP 图片');
      const chunks = []; let size = 0;
      for await (const chunk of request.iterator({ destroyOnReturn: false })) { size += chunk.length; if (size > 8 * 1024 * 1024) { request.resume(); fail(413, 'BODY_TOO_LARGE', '每张图片不能超过8MiB'); } chunks.push(chunk); }
      if (!size) fail(400, 'IMAGE_INVALID', '图片为空');
      let image;
      try { image = await sanitizeImage(Buffer.concat(chunks)); } catch (error) { if (error.imageUnavailable) fail(503, 'IMAGE_UNAVAILABLE', error.message); fail(400, 'IMAGE_INVALID', '图片无法解码、尺寸过大或格式无效'); }
      ctx.authenticate(request);
      if (image.size > 8 * 1024 * 1024) fail(413, 'BODY_TOO_LARGE', '处理后的图片超过8MiB');
      const id = randomUUID();
      run('INSERT INTO social_media VALUES(?,?,?,?,?,?,?,?,?)', id, userId, purpose, image.mime, image.width, image.height, image.size, image.bytes, now());
      ok(response, { id, mime: image.mime, width: image.width, height: image.height, size: image.size }, 201); return true;
    }
    if (method === 'GET' && (match = /^\/api\/social\/media\/([^/]+)$/.exec(path))) {
      let media = canReadMedia(match[1], userId);
      if (!media) fail(404, 'NOT_FOUND', '图片不存在或你无权访问');
      try { media = await imageVariant(media,url.searchParams.get('edge')); } catch(error) { if(error instanceof RangeError) fail(400,'VALIDATION','图片尺寸无效'); throw error; }
      ctx.authenticate(request); if(!canReadMedia(match[1],userId)) fail(404,'NOT_FOUND','图片不存在或你无权访问');
      response.writeHead(200, { ...headers, 'Content-Type': media.mime, 'Content-Length': media.size, 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline' }); response.end(Buffer.from(media.bytes)); return true;
    }
    if (method === 'GET' && path === '/api/social/summary') { ok(response, summary(userId)); return true; }
    if (method === 'POST' && (match = /^\/api\/social\/conversations\/([^/]+)\/read$/.exec(path))) {
      const body = await readBody(request), id = match[1]; const conversation = requireConversation(id, userId);
      if (conversation.type === 'room') { ok(response, { ok: true }); return true; }
      let seq = query('SELECT MAX(seq) AS n FROM messages WHERE conversation_id=?', id).n ?? 0;
      if (body.messageId) { const message = query('SELECT seq FROM messages WHERE id=? AND conversation_id=?', body.messageId, id); if (!message) fail(400, 'CURSOR_INVALID', '消息不存在'); seq = message.seq; }
      run('INSERT INTO social_reads VALUES(?,?,?) ON CONFLICT(conversation_id,user_id) DO UPDATE SET last_seq=MAX(last_seq,excluded.last_seq)', id, userId, seq);
      ctx.listState.read(id, userId, Number.isSafeInteger(body.unreadVersion) && body.unreadVersion >= 0 ? body.unreadVersion : 0);
      notifyUsers([userId]); ok(response, { ok: true }); return true;
    }
    if (method === 'GET' && path === '/api/social/search') {
      const search = checkText(url.searchParams.get('query') ?? '', '搜索', 100).trim();
      if (!search) { ok(response, { users: [], conversations: [], messages: [] }); return true; }
      const pattern = `%${search.replace(/[!%_]/g, c => '!' + c)}%`;
      const users = friendIds(userId).map(basicUser).filter(u => (u.nickname + u.username).toLocaleLowerCase().includes(search.toLocaleLowerCase()));
      const conversations = all(`SELECT c.* FROM conversations c JOIN members m ON m.conversation_id=c.id WHERE m.user_id=? AND c.type='friend'`, userId).map(c => conversationOf(c, userId)).filter(c => (c.title + (c.inviteCode ?? '')).toLocaleLowerCase().includes(search.toLocaleLowerCase()));
      const messages = all("SELECT m.* FROM messages m JOIN members b ON b.conversation_id=m.conversation_id LEFT JOIN conversation_state s ON s.conversation_id=m.conversation_id AND s.user_id=b.user_id WHERE b.user_id=? AND EXISTS(SELECT 1 FROM conversations c WHERE c.id=m.conversation_id AND c.type='friend') AND m.seq>COALESCE(s.cleared_seq,0) AND m.text LIKE ? ESCAPE '!' ORDER BY m.seq DESC LIMIT 100", userId, pattern).map(m => ctx.messageOf(m, userId));
      ok(response, { users, conversations, messages }); return true;
    }
    if (/^\/api\/social\/(feed|posts|invitations|notifications)(?:\/|$)/.test(path)) fail(410,'FEATURE_REMOVED','该功能已移除');
    fail(404,'NOT_FOUND','接口不存在');
  }
  return {route,basicUser,userFor,profileOf,unreadCount,resolveReference,validateReference:locator,notifyProfile,summary,onlineFor};
}
