import {writingStyle,WRITING_FONTS,WRITING_INKS} from '../web/writing-core.js';
import {readMarks} from '../web/text-marks.js';
import { validLocation } from '../web/chat-location.js';
import { randomUUID } from 'node:crypto';
import { sanitizeImage, imageVariant } from './images.mjs';
import { STICKERS as ORIGINAL_STICKERS, LEGACY_STICKER_LABELS } from '../web/chat-catalog.js';

const STICKERS = new Map(ORIGINAL_STICKERS.map(s => [s.id, s.label]));
const READABLE_STICKERS = new Map([...Object.entries(LEGACY_STICKER_LABELS), ...STICKERS]);
const EFFECTS = ['moon', 'stars', 'hug'];
const LIVE = [...STICKERS.keys()];
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
const parse = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };
const emptyContent = () => ({ kind: 'text', stickerId: null, mediaIds: [], replyToMessageId: null, placement: null, location: null });
const publicMedia = row => ({ id: row.id, kind: row.kind, mime: row.mime, width: row.width, height: row.height, durationMs: row.duration_ms, size: row.size });
export function isEmoji(value) {
  return typeof value === 'string' && value.length <= 64 && [...segmenter.segment(value)].length === 1 &&
    (/\p{Extended_Pictographic}/u.test(value) || /^\p{Regional_Indicator}{2}$/u.test(value) || /^[0-9#*]\uFE0F?\u20E3$/u.test(value)) && !/[\u0000-\u001f\u007f]/u.test(value);
}
const emojiCombination = value => typeof value === 'string' && value.length <= 256 && [...segmenter.segment(value)].length > 0 && [...segmenter.segment(value)].length <= 8 && [...segmenter.segment(value)].every(item => isEmoji(item.segment));

/** Accept PCM only, discard auxiliary chunks and rebuild an interoperable WAV. */
export function sanitizeVoice(bytes) {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE' || bytes.readUInt32LE(4) + 8 !== bytes.length) throw new Error('WAV_HEADER');
  let offset = 12, format, samples;
  while (offset + 8 <= bytes.length) {
    const name = bytes.toString('ascii', offset, offset + 4), size = bytes.readUInt32LE(offset + 4), start = offset + 8;
    if (start + size > bytes.length) throw new Error('WAV_CHUNK');
    if (name === 'fmt ') {
      if (format || size < 16) throw new Error('WAV_FORMAT');
      format = bytes.subarray(start, start + size);
    }
    if (name === 'data') { if (samples) throw new Error('WAV_DATA'); samples = bytes.subarray(start, start + size); }
    offset = start + size + (size % 2);
  }
  if (offset !== bytes.length || !format || !samples || format.readUInt16LE(0) !== 1 || format.readUInt16LE(2) !== 1 || format.readUInt32LE(4) !== 16000 || format.readUInt32LE(8) !== 32000 || format.readUInt16LE(12) !== 2 || format.readUInt16LE(14) !== 16 || !samples.length || samples.length % 2 || samples.length > 1_920_000) throw new Error('WAV_FORMAT');
  const output = Buffer.alloc(44 + samples.length);
  output.write('RIFF'); output.writeUInt32LE(output.length - 8, 4); output.write('WAVEfmt ', 8); output.writeUInt32LE(16, 16); output.writeUInt16LE(1, 20); output.writeUInt16LE(1, 22); output.writeUInt32LE(16000, 24); output.writeUInt32LE(32000, 28); output.writeUInt16LE(2, 32); output.writeUInt16LE(16, 34); output.write('data', 36); output.writeUInt32LE(samples.length, 40); samples.copy(output, 44);
  return { bytes: output, mime: 'audio/wav', width: 0, height: 0, durationMs: Math.round(samples.length / 32), size: output.length };
}

/** Persist confirmed content only. Drafts and live feedback never enter this module's tables. */
export function createChatFeatures(ctx) {
  const { query, all, run, transaction, fail, readBody, ok, headers, notifyUsers, requireConversation, memberIds, messageOf, authenticate, liveConnections, presenceFor, sendEvent } = ctx;
  const lastLive = new Map(); let nextSweep = 0;
  const now = () => new Date().toISOString();
  function field(value, name, max = 128, allowEmpty = false) {
    if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) fail(400, 'VALIDATION', `${name}无效或过长`);
    return value;
  }
  function active(id, userId) { const row = requireConversation(id, userId); if (row.status !== 'active') fail(409, 'ROOM_ENDED', '房间已结束，当前内容只能查看'); return row; }
  const changed = (id, messageId) => notifyUsers(memberIds(id), 'chat.changed', { conversationId: id, ...(messageId ? { messageId } : {}) });
  function submittedContent(body) {
    const content = emptyContent();
    try {const marks=readMarks(body.text??'',body.textMarks);if(marks.length)content.textMarks=marks;}
    catch {fail(400,'TEXT_MARKS_INVALID','文字标记无效，请重新选择文字');}
    if (body.stickerId !== undefined && body.stickerId !== null && body.stickerId !== '') {
      if (!STICKERS.has(body.stickerId)) fail(400, 'STICKER_INVALID', '贴纸不存在');
      content.stickerId = body.stickerId; content.kind = 'sticker';
    }
    if (body.mediaIds !== undefined) {
      if (!Array.isArray(body.mediaIds) || body.mediaIds.length > 9 || body.mediaIds.some(id => typeof id !== 'string' || !id || id.length > 128) || new Set(body.mediaIds).size !== body.mediaIds.length) fail(400, 'MEDIA_INVALID', '附件列表无效，最多9张图片');
      content.mediaIds = body.mediaIds;
      if (content.mediaIds.length) {
        if (content.stickerId) fail(400, 'MEDIA_INVALID', '贴纸和附件需要分别发送');
        // Kind is derived from owned immutable server media, never from client labels.
        const kinds = new Set(content.mediaIds.map(id => query('SELECT kind FROM chat_media WHERE id=?', id)?.kind));
        if (kinds.size !== 1 || !['image', 'voice'].includes([...kinds][0]) || (kinds.has('voice') && content.mediaIds.length !== 1)) fail(400, 'MEDIA_INVALID', '附件不存在或类型不能混合');
        content.kind = [...kinds][0];
      }
    }
    if (body.replyToMessageId !== undefined && body.replyToMessageId !== null && body.replyToMessageId !== '') content.replyToMessageId = field(body.replyToMessageId, '引用消息');
    if (body.placement !== undefined && body.placement !== null) {
      const point = body.placement;
      if (!content.stickerId || !point || typeof point !== 'object' || !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1 || body.text?.trim() || content.replyToMessageId || body.reference) fail(400, 'PLACEMENT_INVALID', '拖放仅发送当前贴纸，落点必须在对方区域内');
      content.placement = { x: Math.round(point.x * 10000) / 10000, y: Math.round(point.y * 10000) / 10000 };
      if (point.target !== undefined) {
        if (!['sender','recipient'].includes(point.target)) fail(400, 'PLACEMENT_INVALID', '贴纸目标区域无效');
        content.placement.target = point.target;
      }
      if(point.corner!==undefined) {if(typeof point.corner!=='boolean') fail(400,'PLACEMENT_INVALID','贴纸落点无效');content.placement.corner=point.corner;}
      if (point.trail !== undefined) {
        if (!Array.isArray(point.trail) || point.trail.length < 2 || point.trail.length > 64 || point.trail.some(p => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) fail(400, 'PLACEMENT_INVALID', '贴纸轨迹无效');
        content.placement.trail = point.trail.map(p => ({x:Math.round(p.x*10000)/10000,y:Math.round(p.y*10000)/10000}));
      }
    }
    if (body.location !== undefined && body.location !== null) {
      if (!validLocation(body.location) || content.kind !== 'text' || body.reference || content.placement) fail(400, 'LOCATION_INVALID', '位置信息无效，不能和其他附件混合发送');
      const point = body.location;
      content.location = { latitude: Math.round(point.latitude * 1000000) / 1000000, longitude: Math.round(point.longitude * 1000000) / 1000000, accuracy: Math.round(point.accuracy), label: point.label.trim() };
      if (!content.location.label) fail(400, 'LOCATION_INVALID', '位置名称不能为空');
      content.kind = 'location';
    }
    return content;
  }
  const contentOf = row => ({ ...emptyContent(), ...parse(row.content_json, {}) });
  function validateNew(content, id, userId) {
    if (content.replyToMessageId && !ctx.listState.visible(query('SELECT * FROM messages WHERE id=? AND conversation_id=?', content.replyToMessageId, id), userId)) fail(400, 'REPLY_INVALID', '只能引用当前会话中可见的消息');
    for (const mediaId of content.mediaIds) {
      const media = query('SELECT * FROM chat_media WHERE id=? AND owner_id=? AND conversation_id=? AND message_id IS NULL', mediaId, userId, id);
      if (!media || media.kind !== content.kind) fail(400, 'MEDIA_INVALID', '附件不属于你、会话不匹配或已经发送');
    }
  }
  function bindMessage(content, messageId) {
    for (const id of content.mediaIds) run('UPDATE chat_media SET message_id=? WHERE id=? AND message_id IS NULL', messageId, id);
  }
  function readable(row) {
    const content = contentOf(row);
    return row.text || (content.kind === 'sticker' ? `[贴纸：${READABLE_STICKERS.get(content.stickerId) ?? '表情'}]` : content.kind === 'image' ? '[图片]' : content.kind === 'voice' ? '[语音]' : content.kind === 'location' ? '[位置]' : '');
  }
  function enrich(row, message, viewer) {
    const content = contentOf(row), reactions = new Map();
    for (const reaction of all('SELECT emoji,user_id FROM chat_reactions WHERE message_id=? ORDER BY user_id', row.id)) {
      if (!reactions.has(reaction.emoji)) reactions.set(reaction.emoji, []);
      reactions.get(reaction.emoji).push(reaction.user_id);
    }
    let replyTo = null;
    if (content.replyToMessageId) {
      const original = query('SELECT * FROM messages WHERE id=? AND conversation_id=?', content.replyToMessageId, row.conversation_id);
      // Never render reference_json or its inaccessible post text as a quoted snapshot.
      replyTo = ctx.listState.visible(original, viewer) ? { id: original.id, senderId: original.sender_id, text: readable(original).slice(0, 512), available: true } : { id: content.replyToMessageId, senderId: '', text: '原消息不可访问', available: false };
    }
    return { ...message, textMarks:content.textMarks||[], stickerInteractions:all('SELECT user_id AS userId,action,created_at AS createdAt FROM chat_sticker_interactions WHERE message_id=? ORDER BY created_at',row.id), writingStyle: appearance(row.sender_id), kind: content.kind, stickerId: content.stickerId, placement: content.placement, location: content.location, media: content.mediaIds.map(id => query('SELECT id,kind,mime,width,height,duration_ms,size FROM chat_media WHERE id=? AND message_id=?', id, row.id)).filter(Boolean).map(publicMedia), replyTo, reactions: [...reactions].map(([emoji, userIds]) => ({ emoji, userIds })), effect: row.effect ?? null, summary: readable(row) };
  }
  const preferences = userId => {
    const saved = parse(query('SELECT data FROM chat_preferences WHERE user_id=?', userId)?.data, {});
    const own = values => Array.isArray(values) ? [...new Set(values.filter(id => STICKERS.has(id)))].slice(0, 48) : [];
    return { stickerHaptics:saved.stickerHaptics!==false, writerFont:WRITING_FONTS.includes(saved.writerFont)?saved.writerFont:'hand',writerInk:WRITING_INKS.includes(saved.writerInk)?saved.writerInk:'purple',readerFont:['original',...WRITING_FONTS].includes(saved.readerFont)?saved.readerFont:'original', layout: saved.layout || 'paper', favoriteEmoji: [], recentEmoji: [], favoriteStickers: own(saved.favoriteStickers), recentStickers: own(saved.recentStickers), stickerPack: ['jelly', 'doodle'].includes(saved.stickerPack) ? saved.stickerPack : 'jelly' };
  };
  const appearance = userId => {const prefs=preferences(userId);return writingStyle({font:prefs.writerFont,ink:prefs.writerInk});};
  function expressionOf(row) { return { id: row.id, ownerId: row.owner_id, kind: row.kind, value: row.value, label: row.label }; }
  function codewordOf(row) {
    const members = memberIds(row.conversation_id), acceptedBy = all('SELECT user_id FROM chat_codeword_acceptances WHERE codeword_id=? ORDER BY user_id', row.id).map(x => x.user_id).filter(id => members.includes(id));
    return { id: row.id, ownerId: row.owner_id, phrase: row.phrase, effect: row.effect, acceptedBy, enabled: members.length >= 2 && members.every(id => acceptedBy.includes(id)) };
  }
  function effectFor(id, text) {
    const word = query('SELECT * FROM chat_codewords WHERE conversation_id=? AND phrase=?', id, text.trim().normalize('NFC'));
    return word && codewordOf(word).enabled ? word.effect : null;
  }
  async function readBinary(request, limit) {
    const chunks = []; let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > limit) { request.resume(); fail(413, 'BODY_TOO_LARGE', '附件过大'); }
      chunks.push(chunk);
    }
    authenticate(request);
    if (!size) fail(400, 'MEDIA_INVALID', '附件为空');
    return Buffer.concat(chunks);
  }
  async function route(request, response, url, userId, auth) {
    const path = url.pathname, method = request.method;
    let match;
    if (path === '/api/chat/preferences') {
      if (method === 'GET') { ok(response, preferences(userId)); return true; }
      if (method === 'PATCH' || method === 'POST') {
        const body = await readBody(request), next = preferences(userId);
        for(const [key,values] of [['writerFont',WRITING_FONTS],['writerInk',WRITING_INKS],['readerFont',['original',...WRITING_FONTS]]]) {if(body[key]!==undefined){if(!values.includes(body[key]))fail(400,'VALIDATION','字迹设置无效');next[key]=body[key];}}
        if(body.stickerHaptics!==undefined) {if(typeof body.stickerHaptics!=='boolean')fail(400,'VALIDATION','触感设置无效');next.stickerHaptics=body.stickerHaptics;}
        if (body.layout !== undefined) { if (!['duo', 'context', 'paper'].includes(body.layout)) fail(400, 'VALIDATION', '布局无效'); next.layout = body.layout; }
        if (body.stickerPack !== undefined) { if (!['jelly', 'doodle'].includes(body.stickerPack)) fail(400, 'VALIDATION', '表情画风无效'); next.stickerPack = body.stickerPack; }
        for (const [key, limit, validator] of [['favoriteStickers', 48, value => STICKERS.has(value)], ['recentStickers', 48, value => STICKERS.has(value)]]) {
          if (body[key] === undefined) continue;
          if (!Array.isArray(body[key]) || body[key].length > limit || body[key].some(value => !validator(value))) fail(400, 'VALIDATION', '表情偏好无效或数量过多');
          next[key] = [...new Set(body[key])];
        }
        run('INSERT INTO chat_preferences VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data', userId, JSON.stringify(next));
        notifyUsers([userId], 'chat.preferences', next);
        if(body.writerFont!==undefined||body.writerInk!==undefined){const ids=new Set(liveConnections().filter(connection=>connection.userId===userId).map(connection=>connection.conversationId));for(const id of ids)notifyUsers(memberIds(id),'chat.writing-style',{conversationId:id,userId,writingStyle:appearance(userId)});}
        ok(response, next); return true;
      }
    }
    if(method==='POST' && (match=/^\/api\/conversations\/([^/]+)\/messages\/([^/]+)\/sticker-interaction$/.exec(path))) {
      const [,id,messageId]=match,body=await readBody(request);active(id,userId);
      const source=query('SELECT * FROM messages WHERE id=? AND conversation_id=?',messageId,id),content=source&&contentOf(source);
      if(!source||!ctx.listState.visible(source,userId)||source.sender_id===userId||!STICKERS.has(content.stickerId))fail(404,'NOT_FOUND','这张贴纸不可互动');
      if(!['arrive','catch','return'].includes(body.action))fail(400,'VALIDATION','互动方式无效');
      const key=field(body.clientKey,'互动标识',128),placement=body.action==='return'?submittedContent({text:'',stickerId:content.stickerId,placement:body.placement}).placement:null;
      if(body.action==='return'&&(!placement||placement.target!=='recipient'))fail(400,'PLACEMENT_INVALID','回送需要选择对方区域');
      const payload=JSON.stringify(placement),old=query('SELECT * FROM chat_sticker_interactions WHERE message_id=? AND user_id=? AND action=?',messageId,userId,body.action);
      if(old){if(old.payload!==payload)fail(409,'INTERACTION_CONFLICT','这张贴纸已回送');ok(response,{message:messageOf(source,userId)});return true;}
      if(query('SELECT 1 FROM chat_sticker_interactions WHERE user_id=? AND client_key=?',userId,key))fail(409,'INTERACTION_CONFLICT','互动标识已经使用');
      const connection=liveConnections(id,userId).find(c=>c.clientId===body.clientId&&c.tokenHash===auth.tokenHash);
      if(!connection||!presenceFor(id,userId).bothPresent||Date.now()-Date.parse(source.created_at)>30000)fail(409,'INTERACTION_EXPIRED','此刻已结束，请重新送一张贴纸');
      const createdAt=now(),event={conversationId:id,messageId,userId,action:body.action,eventId:key,stickerId:content.stickerId,placement,createdAt};
      run('INSERT INTO chat_sticker_interactions VALUES(?,?,?,?,?,?)',messageId,userId,body.action,key,payload,createdAt);
      for(const c of liveConnections(id))sendEvent(c,'chat.sticker-interaction',event);
      changed(id,messageId);ok(response,{message:messageOf(source,userId),event});return true;
    }
    if (method === 'POST' && (match = /^\/api\/conversations\/([^/]+)\/messages\/refresh$/.exec(path))) {
      const id=match[1],body=await readBody(request);requireConversation(id,userId);
      if(!Array.isArray(body.ids)||body.ids.length>200||body.ids.some(value=>typeof value!=='string'||value.length>128))fail(400,'VALIDATION','消息列表无效');
      const ids=[...new Set(body.ids)];const rows=ids.length?all('SELECT * FROM messages WHERE conversation_id=? AND seq>? AND id IN ('+ids.map(()=>'?').join(',')+') ORDER BY seq',id,ctx.listState.floor(id,userId),...ids):[];
      ok(response,rows.map(row=>messageOf(row,userId)));return true;
    }
    if (method === 'GET' && (match = /^\/api\/chat\/media\/([^/]+)$/.exec(path))) {
      let media = query('SELECT * FROM chat_media WHERE id=?', match[1]);
      if (!media || (!media.message_id && media.owner_id !== userId) || !query('SELECT 1 FROM members WHERE conversation_id=? AND user_id=?', media?.conversation_id ?? '', userId)) fail(404, 'NOT_FOUND', '附件不存在或你无权访问');
      requireConversation(media.conversation_id, userId);
      if (media.message_id && !ctx.listState.visible(query('SELECT * FROM messages WHERE id=?',media.message_id),userId)) fail(404,'NOT_FOUND','附件已从你的聊天记录移除');
      try { media = await imageVariant(media,url.searchParams.get('edge'), !ctx.ephemeral); } catch(error) { if(error instanceof RangeError) fail(400,'VALIDATION','图片尺寸无效'); throw error; }
      authenticate(request);
      if(!query('SELECT 1 FROM chat_media WHERE id=?',match[1]) || !query('SELECT 1 FROM members WHERE conversation_id=? AND user_id=?',media.conversation_id,userId)) fail(404,'NOT_FOUND','附件不存在或你无权访问');
      if (media.message_id && !ctx.listState.visible(query('SELECT * FROM messages WHERE id=?',media.message_id),userId)) fail(404,'NOT_FOUND','附件已从你的聊天记录移除');
      response.writeHead(200, { ...headers, 'Content-Type': media.mime, 'Content-Length': media.size, 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline', 'Accept-Ranges': 'none' }); response.end(Buffer.from(media.bytes)); return true;
    }
    if (method === 'POST' && (match = /^\/api\/chat\/media\/([^/]+)\/discard$/.exec(path))) {
      await readBody(request);
      const media = query('SELECT owner_id,message_id FROM chat_media WHERE id=?', match[1]);
      if (!media || media.owner_id !== userId) fail(404, 'NOT_FOUND', '附件不存在或你无权移除');
      if (media.message_id) fail(409, 'MEDIA_BOUND', '已发送的附件不能作为草稿移除');
      run('DELETE FROM chat_media WHERE id=? AND owner_id=? AND message_id IS NULL', match[1], userId);
      ok(response, { ok: true }); return true;
    }
    match = /^\/api\/conversations\/([^/]+)\/(media|search|expressions|codewords|live-reaction)(?:\/([^/]+)\/(delete|accept))?$/.exec(path);
    if (match) {
      const [, id, sub, entityId, action] = match;
      requireConversation(id, userId);
      if (sub === 'media' && method === 'POST' && !entityId) {
        active(id, userId);
        const kind = url.searchParams.get('kind');
        if (!['image', 'voice'].includes(kind)) fail(400, 'VALIDATION', '附件类型无效');
        const type = request.headers['content-type'] ?? '';
        if (kind === 'image' ? !/^image\/(png|jpeg|webp)(?:;|$)/i.test(type) : !/^audio\/(wav|wave|x-wav)(?:;|$)/i.test(type)) fail(415, 'CONTENT_TYPE', kind === 'image' ? '仅支持PNG、JPEG、WebP图片' : '语音需要16kHz单声道PCM WAV');
        if (query('SELECT COUNT(*) AS n FROM chat_media WHERE owner_id=? AND message_id IS NULL', userId).n >= 40) fail(429, 'MEDIA_LIMIT', '待发送附件过多，请稍后重试');
        const bytes = await readBinary(request, kind === 'image' ? 8 * 1024 * 1024 : 2 * 1024 * 1024);
        let media;
        try { media = kind === 'image' ? { ...(await sanitizeImage(bytes)), durationMs: 0 } : sanitizeVoice(bytes); }
        catch (error) { if (error.imageUnavailable) fail(503, 'IMAGE_UNAVAILABLE', error.message); fail(400, kind === 'image' ? 'IMAGE_INVALID' : 'VOICE_INVALID', kind === 'image' ? '图片无法解码或尺寸过大' : '语音格式无效，最长60秒'); }
        authenticate(request); active(id, userId);
        ctx.quota?.(id, media.size);
        if (media.size > (kind === 'image' ? 8 * 1024 * 1024 : 1_920_044)) fail(413, 'BODY_TOO_LARGE', '附件过大');
        if (query('SELECT COUNT(*) AS n FROM chat_media WHERE owner_id=? AND message_id IS NULL', userId).n >= 40) fail(429, 'MEDIA_LIMIT', '待发送附件过多，请稍后重试');
        const mediaId = randomUUID();
        run('INSERT INTO chat_media VALUES(?,?,?,NULL,?,?,?,?,?,?,?,?)', mediaId, id, userId, kind, media.mime, media.width, media.height, media.durationMs, media.size, media.bytes, now());
        ok(response, publicMedia(query('SELECT * FROM chat_media WHERE id=?', mediaId)), 201); return true;
      }
      if (sub === 'search' && method === 'GET' && !entityId) {
        const text = field(url.searchParams.get('q') ?? '', '搜索内容', 128, true).trim().toLocaleLowerCase();
        // Bound the result in SQL; rich labels are server-owned, and referenced
        // post content and private drafts never enter this search projection.
        const pattern = `%${text.replace(/[!%_]/g, value => '!' + value)}%`, kinds = [];
        if ('[图片]'.includes(text)) kinds.push('image');
        if ('[语音]'.includes(text)) kinds.push('voice');
        if ('[位置]'.includes(text)) kinds.push('location');
        const stickerIds = [...READABLE_STICKERS].filter(([, label]) => `[贴纸：${label}]`.includes(text)).map(([id]) => id);
        const conditions = ["text LIKE ? ESCAPE '!'"], params = [pattern];
        if (kinds.length) { conditions.push(`json_extract(CASE WHEN content_json='' THEN '{}' ELSE content_json END,'$.kind') IN (${kinds.map(() => '?').join(',')})`); params.push(...kinds); }
        if (stickerIds.length) { conditions.push(`json_extract(CASE WHEN content_json='' THEN '{}' ELSE content_json END,'$.stickerId') IN (${stickerIds.map(() => '?').join(',')})`); params.push(...stickerIds); }
        const matches = text ? all(`SELECT * FROM messages WHERE conversation_id=? AND seq>? AND (${conditions.join(' OR ')}) ORDER BY seq DESC LIMIT 50`, id, ctx.listState.floor(id,userId), ...params) : [];
        ok(response, { messages: matches.map(row => messageOf(row, userId)) }); return true;
      }
      if (sub === 'expressions') {
        if (method === 'GET' && !entityId) { ok(response, { expressions: all('SELECT * FROM chat_expressions WHERE conversation_id=? ORDER BY created_at,id', id).filter(row => row.kind === 'sticker' && STICKERS.has(row.value)).map(expressionOf) }); return true; }
        if (method === 'POST' && !entityId) {
          const body = await readBody(request); active(id, userId);
          const kind = body.kind, value = field(body.value, '表情内容', 256), label = field(body.label ?? '', '表情名称', 40, true).trim(), key = field(body.clientKey, '操作标识');
          if (kind !== 'sticker' || !STICKERS.has(value)) fail(400, 'VALIDATION', '请选择小引号原创表情');
          const existing = query('SELECT * FROM chat_expressions WHERE owner_id=? AND client_key=?', userId, key);
          if (existing) { if (existing.conversation_id !== id || existing.kind !== kind || existing.value !== value || existing.label !== label) fail(409, 'IDEMPOTENCY_CONFLICT', '操作标识已用于其他内容'); ok(response, expressionOf(existing)); return true; }
          if (query('SELECT 1 FROM chat_mutations WHERE user_id=? AND operation=? AND client_key=?', userId, 'expression', key)) fail(409, 'MUTATION_REMOVED', '这项共享表情已移除，请重新添加');
          if (query(`SELECT COUNT(*) AS n FROM chat_expressions WHERE conversation_id=? AND kind='sticker' AND value IN (${ORIGINAL_STICKERS.map(() => '?').join(',')})`, id, ...STICKERS.keys()).n >= 80) fail(409, 'EXPRESSION_LIMIT', '共享表情盒最多80项');
          const entity = randomUUID(); transaction(() => { run('INSERT INTO chat_expressions VALUES(?,?,?,?,?,?,?,?)', entity, id, userId, kind, value, label, key, now()); run('INSERT INTO chat_mutations VALUES(?,?,?,?)', userId, 'expression', key, entity); }); changed(id); ok(response, expressionOf(query('SELECT * FROM chat_expressions WHERE id=?', entity)), 201); return true;
        }
        if (method === 'POST' && action === 'delete') {
          await readBody(request); active(id, userId);
          const row = query('SELECT * FROM chat_expressions WHERE id=? AND conversation_id=?', entityId, id);
          if (!row) fail(404, 'NOT_FOUND', '共享表情不存在'); if (row.owner_id !== userId) fail(403, 'NOT_OWNER', '只能移除自己加入的共享表情');
          transaction(() => { run('INSERT OR IGNORE INTO chat_mutations VALUES(?,?,?,?)', userId, 'expression', row.client_key, entityId); run('DELETE FROM chat_expressions WHERE id=?', entityId); }); changed(id); ok(response, { ok: true }); return true;
        }
      }
      if (sub === 'codewords') {
        if (method === 'GET' && !entityId) { ok(response, { codewords: all('SELECT * FROM chat_codewords WHERE conversation_id=? ORDER BY created_at,id', id).map(codewordOf) }); return true; }
        if (method === 'POST' && !entityId) {
          const body = await readBody(request); active(id, userId);
          const phrase = field(body.phrase, '暗号', 80).trim().normalize('NFC'), effect = body.effect, key = field(body.clientKey, '操作标识');
          if (!EFFECTS.includes(effect)) fail(400, 'VALIDATION', '暗号效果无效');
          const existing = query('SELECT * FROM chat_codewords WHERE owner_id=? AND client_key=?', userId, key);
          if (existing) { if (existing.conversation_id !== id || existing.phrase !== phrase || existing.effect !== effect) fail(409, 'IDEMPOTENCY_CONFLICT', '操作标识已用于其他内容'); ok(response, codewordOf(existing)); return true; }
          if (query('SELECT 1 FROM chat_mutations WHERE user_id=? AND operation=? AND client_key=?', userId, 'codeword', key)) fail(409, 'MUTATION_REMOVED', '这条暗号已删除，请重新创建');
          if (query('SELECT 1 FROM chat_codewords WHERE conversation_id=? AND phrase=?', id, phrase)) fail(409, 'CODEWORD_EXISTS', '这个暗号已经存在');
          if (query('SELECT COUNT(*) AS n FROM chat_codewords WHERE conversation_id=?', id).n >= 8) fail(409, 'CODEWORD_LIMIT', '每个会话最多8个暗号');
          const entity = randomUUID(); transaction(() => { run('INSERT INTO chat_codewords VALUES(?,?,?,?,?,?,?)', entity, id, userId, phrase, effect, key, now()); run('INSERT INTO chat_codeword_acceptances VALUES(?,?)', entity, userId); run('INSERT INTO chat_mutations VALUES(?,?,?,?)', userId, 'codeword', key, entity); }); changed(id); ok(response, codewordOf(query('SELECT * FROM chat_codewords WHERE id=?', entity)), 201); return true;
        }
        if (method === 'POST' && entityId && ['accept', 'delete'].includes(action)) {
          const body = await readBody(request); active(id, userId);
          const row = query('SELECT * FROM chat_codewords WHERE id=? AND conversation_id=?', entityId, id);
          if (!row) fail(404, 'NOT_FOUND', '暗号不存在');
          if (action === 'delete') { if (row.owner_id !== userId) fail(403, 'NOT_OWNER', '只能删除自己创建的暗号'); transaction(() => { run('INSERT OR IGNORE INTO chat_mutations VALUES(?,?,?,?)', userId, 'codeword', row.client_key, entityId); run('DELETE FROM chat_codewords WHERE id=?', entityId); }); changed(id); ok(response, { ok: true }); return true; }
          if (typeof body.accepted !== 'boolean') fail(400, 'VALIDATION', '请选择是否同意暗号');
          if (body.accepted) run('INSERT OR IGNORE INTO chat_codeword_acceptances VALUES(?,?)', entityId, userId); else run('DELETE FROM chat_codeword_acceptances WHERE codeword_id=? AND user_id=?', entityId, userId);
          changed(id); ok(response, codewordOf(row)); return true;
        }
      }
      if (sub === 'live-reaction' && method === 'POST' && !entityId) {
        const body = await readBody(request); active(id, userId);
        if (!LIVE.includes(body.emoji)) fail(400, 'VALIDATION', '此刻回应无效');
        const connection = liveConnections(id, userId).find(c => c.clientId === body.clientId && c.tokenHash === auth.tokenHash);
        if (!connection || !presenceFor(id, userId).bothPresent) fail(409, 'NOT_BOTH_LIVE', '双方都在聊天页面时才能发送此刻回应');
        const key = `${id}:${userId}`, previous = lastLive.get(key) ?? 0;
        if (Date.now() - previous < 1200) fail(429, 'TRY_LATER', '等一会儿再回应吧');
        lastLive.set(key, Date.now());
        const eventId = randomUUID();
        for (const target of liveConnections(id)) sendEvent(target, 'chat.live-reaction', { eventId, conversationId: id, userId, emoji: body.emoji });
        ok(response, { ok: true }); return true;
      }
    }
    if (method === 'POST' && (match = /^\/api\/conversations\/([^/]+)\/messages\/([^/]+)\/reaction$/.exec(path))) {
      const [, id, messageId] = match; requireConversation(id, userId);
      const body = await readBody(request); active(id, userId);
      if (!ctx.listState.visible(query('SELECT * FROM messages WHERE id=? AND conversation_id=?', messageId, id),userId)) fail(404, 'NOT_FOUND', '消息不存在');
      if (body.emoji !== '' && !STICKERS.has(body.emoji)) fail(400, 'VALIDATION', '请选择小引号原创表情');
      if (body.emoji === '') run('DELETE FROM chat_reactions WHERE message_id=? AND user_id=?', messageId, userId);
      else run('INSERT INTO chat_reactions VALUES(?,?,?) ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=excluded.emoji', messageId, userId, body.emoji);
      changed(id, messageId); ok(response, messageOf(query('SELECT * FROM messages WHERE id=?', messageId), userId)); return true;
    }
    return false;
  }
  function sweep() {
    if (Date.now() < nextSweep) return;
    nextSweep = Date.now() + 60_000;
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    run('DELETE FROM chat_media WHERE message_id IS NULL AND created_at<?', cutoff);
    for (const [key, time] of lastLive) if (Date.now() - time > 60_000) lastLive.delete(key);
  }
  return { route, submittedContent, contentOf, validateNew, bindMessage, enrich, effectFor, sweep, appearance,
    forget(id) { for (const key of lastLive.keys()) if (key.startsWith(id + ':')) lastLive.delete(key); } };
}
