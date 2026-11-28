import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { createApp } from '../../server/app.mjs';

const require = createRequire(import.meta.url);
const ts = require(resolve(process.env.CHAT_ING_DEVECO || 'D:/DevEco Studio', 'tools/hvigor/hvigor-ohos-plugin/node_modules/typescript'));
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../entry/src/main/ets');
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(check, reason, timeout = 7000) { const start = Date.now(); while (!check()) { if (Date.now() - start > timeout) throw new Error(reason); await delay(25); } }

function nativeRuntime() {
  const controls = { permission: true, capture: null, captured: 0, playbackBytes: 0, captureReleased: 0, rendererReleased: 0, holdPath: '', holdMethod: 'POST', release: null, heldValue: null, dropSend: false };
  class HttpRequest {
    controller = new AbortController(); handlers = new Map();
    on(event, callback) { this.handlers.set(event, callback); }
    destroy() { this.controller.abort(); }
    async request(url, options) {
      const response = await fetch(url, { method: options.method, headers: options.header, body: options.method === 'GET' ? undefined : options.extraData, signal: this.controller.signal });
      const value = { responseCode: response.status, result: options.expectDataType === 1 ? await response.arrayBuffer() : await response.text() };
      if (controls.holdPath === new URL(url).pathname && controls.holdMethod === options.method) {
        controls.holdPath = ''; controls.heldValue = value; await new Promise(resolveGate => { controls.release = resolveGate; });
      }
      if (controls.dropSend && options.method === 'POST' && new URL(url).pathname.endsWith('/messages')) { controls.dropSend = false; throw new Error('test: rich send acknowledgement lost'); }
      return value;
    }
    async requestInStream(url, options) {
      const response = await fetch(url, { headers: options.header, signal: this.controller.signal });
      if (response.status !== 200) return response.status;
      for await (const chunk of response.body) this.handlers.get('dataReceive')?.(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength));
      this.handlers.get('dataEnd')?.(); return response.status;
    }
  }
  const audio = {
    AudioSamplingRate: { SAMPLE_RATE_16000: 16000 }, AudioChannel: { CHANNEL_1: 1 }, AudioSampleFormat: { SAMPLE_FORMAT_S16LE: 1 }, AudioEncodingType: { ENCODING_TYPE_RAW: 0 }, SourceType: { SOURCE_TYPE_MIC: 0 }, StreamUsage: { STREAM_USAGE_MUSIC: 1 }, AudioPrivacyType: { PRIVACY_TYPE_PRIVATE: 1 },
    async createAudioCapturer(options) { assert.equal(options.streamInfo.samplingRate, 16000); return { on(type, callback) { if (type === 'readData') controls.capture = callback; }, async start() { controls.captured++; }, async stop() {}, async release() { controls.captureReleased++; } }; },
    async createAudioRenderer(options) { assert.equal(options.streamInfo.channels, 1); return { async start() {}, async write(bytes) { controls.playbackBytes += bytes.byteLength; return bytes.byteLength; }, async drain() {}, async stop() {}, async release() { controls.rendererReleased++; } }; }
  };
  const kits = {
    '@kit.NetworkKit': { http: { createHttp: () => new HttpRequest(), RequestMethod: { GET: 'GET', POST: 'POST' }, HttpDataType: { STRING: 0, ARRAY_BUFFER: 1 } } },
    '@kit.ArkTS': { util: { generateRandomUUID: randomUUID, TextDecoder: { create: () => { const decoder = new TextDecoder(); return { decodeToString: (bytes, options) => decoder.decode(bytes, options) }; } } } },
    '@kit.ArkData': { preferences: {} }, '@kit.AbilityKit': { abilityAccessCtrl: { createAtManager: () => ({ requestPermissionsFromUser: async () => ({ authResults: [controls.permission ? 0 : -1] }) }) } },
    '@kit.AccessibilityKit': { accessibility: { isAnimationReduceEnabledSync: () => false, onAnimationReduceStateChange() {}, offAnimationReduceStateChange() {} } },
    '@kit.BasicServicesKit': { deviceInfo: { sdkApiVersion: 26 } }, '@kit.AudioKit': { audio },
    '@kit.ImageKit': { image: { createImageSource: () => ({ async createPixelMap() { return { release() {} }; }, release() {} }) } }
  };
  const context = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, ArrayBuffer, Uint8Array, DataView, Observed: value => value });
  const cache = new Map();
  cache.set(resolve(root, 'network/ServiceEndpoint.ets'), { exports: {
    ServiceEndpoint: Object.freeze({ production: false, origin: 'http://127.0.0.1:4317' })
  } });
  function load(path) {
    if (cache.has(path)) return cache.get(path).exports;
    const source = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true } }).outputText;
    const module = { exports: {} }; cache.set(path, module);
    const localRequire = name => kits[name] || (name.startsWith('.') ? load(resolve(dirname(path), `${name}.ets`)) : (() => { throw new Error('Unexpected native module ' + name); })());
    vm.runInContext(`(function(require,module,exports){${source}\n})`, context, { filename: path })(localRequire, module, module.exports);
    return module.exports;
  }
  return { chat: load(resolve(root, 'model/ChatStore.ets')).chat, load: relative => load(resolve(root, relative + '.ets')), controls };
}


async function durableConversation(chat) {
  const peer=await chat.socialRequest('/auth/register',JSON.stringify({username:'fixture_'+crypto.randomUUID().slice(0,12),password:'password123'}));
  const request=await chat.socialRequest('/friends/requests',JSON.stringify({userId:peer.user.id}));
  const response=await fetch(chat.baseURL+'/api/friends/requests/'+request.id+'/accept',{method:'POST',headers:{Authorization:'Bearer '+peer.token,'Content-Type':'application/json'},body:'{}'});assert.equal(response.status,200);
  return chat.socialRequest('/conversations/friend',JSON.stringify({userId:peer.user.id}));
}
async function friendPair(a,b) {
  const request=await a.socialRequest('/friends/requests',JSON.stringify({userId:b.user.id}));
  await b.socialRequest('/friends/requests/'+request.id+'/accept','{}');await a.openFriend(b.user.id);await b.openFriend(a.user.id);
}
test('native emoji edits preserve complete tone, flag, keycap and ZWJ clusters', () => {
  const text = nativeRuntime().load('model/ChatText');
  for (const emoji of ['👍🏽', '🇨🇳', '1️⃣', '👨‍👩‍👧‍👦', '❤️‍🔥', '🏳️‍🌈']) {
    const value = '甲' + emoji + '乙';
    assert.equal(text.deleteAtSelection(value, 1 + emoji.length, 1 + emoji.length).text, '甲乙');
    const inserted = text.insertAtSelection('甲乙', emoji, 1, 1);
    assert.equal(inserted.text, value); assert.equal(inserted.caret, 1 + emoji.length);
  }
  assert.equal(text.deleteAtSelection('甲乙', 0, 0).text, '甲乙');
  assert.equal(text.insertAtSelection('甲乙', '😊', 0, 1).text, '😊乙');
});

test('native original reveals deduplicate, merge, target the recipient and stop on lifecycle changes', async () => {
  const { chat: state } = nativeRuntime();
  state.user = { id: 'me', username: 'me', nickname: '我', avatar: '', animations: true };
  state.current = { id: 'room', type: 'room', status: 'active', peer: { id: 'peer', nickname: '小月' } };
  state.connected = true; state.bothPresent = true; state.page = 'live'; state.ownText = '仍在输入的私密草稿';
  try {
    state.showLiveFeedback('jelly-hug', false, 'peer', 'event-1');
    assert.equal(state.revealSide, 'own'); assert.equal(state.revealSticker, 'jelly-hug'); assert.equal(state.revealSource, '小月');
    const serial = state.revealSerial;
    state.showLiveFeedback('jelly-hug', false, 'peer', 'event-1'); assert.equal(state.revealCount, 1);
    state.showLiveFeedback('jelly-hug', false, 'peer', 'event-2'); assert.equal(state.revealCount, 2); assert.equal(state.revealSerial, serial);
    state.showLiveFeedback('doodle-hug', false, 'me', 'event-3'); assert.equal(state.revealSide, 'peer'); assert.equal(state.revealCount, 1); assert.equal(state.revealSerial, serial + 1);
    state.reducedMotion = true; state.showLiveFeedback('moon', true, 'peer', 'event-4'); assert.equal(state.revealSticker, 'jelly-goodnight', 'reduced mode still presents a quiet readable expression');
    assert.equal(state.ownText, '仍在输入的私密草稿');
    state.handleEvent({ type: 'presence.changed', data: { conversationId: 'room', bothPresent: false } }); assert.equal(state.revealSticker, '');
    state.bothPresent = true; state.page = 'history'; state.showLiveFeedback('jelly-hug', false, 'peer', 'event-5'); assert.equal(state.revealSticker, '');
    state.page = 'live'; state.showLiveFeedback('jelly-hug', false, 'peer', 'event-6'); assert.equal(state.revealSticker, 'jelly-hug');
    state.setForeground(false); assert.equal(state.revealSticker, ''); assert.equal(state.feedbackTimer, -1);
  } finally { state.dispose(); }
});

test('native drag geometry targets valid card coordinates, cancels outside and commits only once in the same session', () => {
  const {StickerDragState,stickerFrame,stickerPoint}=nativeRuntime().load('model/StickerDragState');
  const drag=new StickerDragState(),stage={x:20,y:80,width:320,height:300};
  assert.equal(drag.begin('hug','room','me','emoji'),false);assert.equal(drag.begin('jelly-hug','room','me','emoji'),true);
  drag.move(stage,200,200);assert.equal(drag.valid,true);const frame=stickerFrame(stage,drag.point);assert.ok(frame.x>=stage.x&&frame.y>=stage.y&&frame.x+frame.width<=stage.x+stage.width&&frame.y+frame.height<=stage.y+stage.height);
  assert.equal(drag.take('other-room','me'),null);assert.equal(drag.active,false);
  drag.begin('doodle-hug','room','me','emoji');drag.move(stage,0,0);assert.equal(drag.take('room','me'),null);
  drag.begin('jelly-hug','room','me','emoji');drag.move(stage,200,200);assert.ok(drag.take('room','me'));assert.equal(drag.take('room','me'),null);
  const point=stickerPoint(stage,200,200),mirror=stickerFrame({x:20,y:400,width:320,height:300},point);assert.equal(mirror.x,frame.x);assert.equal(mirror.y-frame.y,320);
});

test('native placed send preserves editor media/text and received drafts; lost acknowledgement retries one immutable message', {timeout:30000}, async t => {
  const app=await createApp({dbPath:':memory:'}),address=await app.listen(0,'127.0.0.1');const first=nativeRuntime(),second=nativeRuntime(),a=first.chat,b=second.chat;
  t.after(async()=>{a.dispose();b.dispose();await delay(60);await app.close();});
  await a.initialize();await b.initialize();await a.saveServer(`http://127.0.0.1:${address.port}`);await b.saveServer(`http://127.0.0.1:${address.port}`);
  await a.authenticate('placed_native_a','password123','甲',true);await b.authenticate('placed_native_b','password123','乙',true);await until(()=>a.connected&&b.connected,'SSE missing');
  await friendPair(a,b);await until(()=>a.bothPresent&&b.bothPresent,'presence missing');
  a.selectSticker('doodle-cuddle');a.changeText('拖放时保留的未发送文字');b.changeText('接收者正在输入');await until(()=>b.peerText==='拖放时保留的未发送文字','draft missing');
  await a.placeSticker('jelly-hug',{x:.25,y:.75});await until(()=>b.latestPeer?.placement?.x===.25,'placed message missing');
  assert.equal(a.ownText,'拖放时保留的未发送文字');assert.equal(a.stickerDraft,'doodle-cuddle');assert.equal(a.ownSent,false);assert.equal(b.ownText,'接收者正在输入');assert.equal(b.peerText,'拖放时保留的未发送文字');assert.equal(b.revealSide,'own');assert.equal(b.revealPoint.y,.75);assert.equal(b.revealCount,1);
  const handler=a.api.onEvent;a.api.onEvent=()=>{};first.controls.dropSend=true;
  await a.placeSticker('doodle-thanks',{x:.75,y:.25});assert.ok(a.placementError);const pending=[...a.placedSends.values()][0];assert.ok(pending);
  a.api.onEvent=handler;await a.retryPlacedSticker();assert.equal(a.placementError,'');assert.equal(a.placedSends.size,0);assert.equal(a.ownText,'拖放时保留的未发送文字');
  const rows=(await a.api.request(`/conversations/${a.current.id}/messages`)).messages;assert.equal(rows.length,2);assert.equal(rows[1].clientMessageId,pending.clientMessageId);
});

test('native rich retry fingerprint, delayed preferences and upload/search navigation cannot roll state back', { timeout: 45000 }, async t => {
  const app = await createApp({ dbPath: ':memory:' }); const address = await app.listen(0, '127.0.0.1');
  const first = nativeRuntime(), second = nativeRuntime(); const a = first.chat, b = second.chat; const fault = first.controls;
  t.after(async () => { fault.release?.(); a.dispose(); b.dispose(); await delay(60); await app.close(); });
  await a.initialize(); await b.initialize(); await a.saveServer(`http://127.0.0.1:${address.port}`); await b.saveServer(`http://127.0.0.1:${address.port}`);
  await a.authenticate('upgrade_race_a', 'password123', '竞态甲', true); await b.authenticate('upgrade_race_b', 'password123', '竞态乙', true);
  await until(() => a.connected && b.connected, 'race SSE missing'); await friendPair(a,b);
  const originalConversation = a.current;
  a.api.stop(); first.controls.dropSend = true; a.selectSticker('doodle-happy'); a.changeText('丢失确认的贴纸'); await a.send();
  const pending = a.outgoingPreview.id; assert.ok(pending); assert.equal(a.outgoingPreview.state,'unconfirmed'); assert.equal(a.ownText,'');
  a.changeText('重试时已经开始的新草稿'); await a.retrySentence(); assert.equal(a.ownText,'重试时已经开始的新草稿'); a.changeText(''); assert.equal(a.latestOwn.stickerId, 'doodle-happy'); assert.equal(a.latestOwn.clientMessageId, pending);
  assert.equal((await a.api.request(`/conversations/${originalConversation.id}/messages`)).messages.length, 1, 'rich retry duplicated the message');
  a.api.connect(); await until(() => a.connected, 'race SSE reconnect missing');
  const otherDeviceSend = async text => {
    const message = await a.api.request(`/conversations/${originalConversation.id}/messages`, 'POST', JSON.stringify({ text, clientMessageId: randomUUID() }));
    await until(() => a.latestOwn?.id === message.id, 'another-device own formal event missing'); return message;
  };
  a.selectSticker('jelly-hug'); assert.equal(a.ownText, '');
  await otherDeviceSend('另一设备的正式消息'); assert.equal(a.stickerDraft, 'jelly-hug'); assert.equal(a.ownSent, false);
  a.leaveConversation(); await a.openConversation(originalConversation); assert.equal(a.stickerDraft, 'jelly-hug'); assert.equal(a.ownSent, false, 'reopening replaced captionless sticker');
  a.removeAttachment();
  const fixtureImage = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#7568dc' } }).png().toBuffer();
  const rawImage = fixtureImage.buffer.slice(fixtureImage.byteOffset, fixtureImage.byteOffset + fixtureImage.byteLength);
  await a.uploadChatMedia(rawImage, 'image'); const captionlessImageId = a.attachmentDrafts[0].id;
  const replyTarget = await otherDeviceSend('另一设备又说了一句'); assert.equal(a.attachmentDrafts[0].id, captionlessImageId); assert.equal(a.ownSent, false);
  a.leaveConversation(); await a.openConversation(originalConversation); assert.equal(a.attachmentDrafts[0].id, captionlessImageId); assert.equal(a.ownSent, false);
  a.removeAttachment(); a.setReply(replyTarget); await otherDeviceSend('引用目标选择后到达的正式消息'); assert.equal(a.replyDraft.id, replyTarget.id); assert.equal(a.ownSent, false); a.setReply(null);
  a.setChatPreview(true, originalConversation.id); await otherDeviceSend('本地录音预览时到达的消息'); assert.equal(a.ownSent, false); assert.equal(a.ownText, ''); a.setChatPreview(false, originalConversation.id);
  fault.holdPath = '/api/chat/preferences'; fault.release = null;
  const earlier = a.rememberSticker('jelly-sad'); await until(() => !!fault.release, 'preference delay missing'); const later = a.rememberSticker('doodle-cuddle');
  assert.ok(a.chatPreferences.recentStickers.includes('jelly-sad') && a.chatPreferences.recentStickers.includes('doodle-cuddle')); fault.release(); await Promise.all([earlier, later]);
  await a.loadChatPreferences(); assert.equal(a.chatPreferences.recentStickers[0], 'doodle-cuddle'); assert.ok(a.chatPreferences.recentStickers.includes('jelly-sad'));
  fault.holdPath = `/api/conversations/${originalConversation.id}/media`; fault.release = null;
  const imageBytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#7568dc' } }).png().toBuffer();
  const upload = a.uploadChatMedia(imageBytes.buffer.slice(imageBytes.byteOffset, imageBytes.byteOffset + imageBytes.byteLength), 'image');
  await until(() => !!fault.release, 'upload delay missing');
  await otherDeviceSend('图片上传中到达的另一端消息'); assert.equal(a.ownSent, false); assert.equal(a.ownText, '');
  const oldUpload = JSON.parse(new TextDecoder().decode(fault.heldValue.result)).data;
  await a.createRoom(); const newConversation = a.current.id; fault.release(); await upload;
  assert.equal(a.current.id, newConversation); assert.equal(a.attachmentDrafts.length, 0);
  await delay(80);
  await assert.rejects(() => a.chatBinary(oldUpload.id), /404|失败/, 'stale pending upload was not discarded');
  await a.endRoom();await a.openConversation(originalConversation);
  fault.holdPath = `/api/conversations/${originalConversation.id}/search`; fault.holdMethod = 'GET'; fault.release = null;
  const search = a.searchConversation('贴纸'); await until(() => !!fault.release, 'search delay missing'); await a.createRoom(); fault.release(); await search;
  assert.equal(a.chatSearch.length, 0); assert.equal(a.chatSearchQuery, '');
});

test('native microphone is explicit, canonical PCM previews can cancel, playback and permission rejection clean up', async () => {
  const runtime = nativeRuntime(); const { ChatVoice } = runtime.load('network/ChatVoice');
  const voice = new ChatVoice(); const controls = runtime.controls;
  assert.equal(controls.captured, 0);
  await voice.begin({}); assert.equal(voice.recording, true); assert.equal(controls.captured, 1);
  controls.capture(new Uint8Array(32000).buffer); await voice.finish();
  assert.equal(voice.recording, false); assert.equal(voice.draft.byteLength, 32044);
  const view = new DataView(voice.draft); assert.equal(view.getUint32(24, true), 16000); assert.equal(view.getUint16(34, true), 16);
  await voice.play(voice.draft, 'preview'); assert.equal(controls.playbackBytes, 32000); assert.equal(voice.playingId, '');
  voice.cancel(); assert.equal(voice.draft, null); await delay(0); assert.ok(controls.captureReleased > 0 && controls.rendererReleased > 0);
  controls.permission = false; await assert.rejects(() => voice.begin({}), /权限/); assert.equal(voice.recording, false);
  controls.permission = true; await voice.begin({}); controls.capture(new Uint8Array(6400).buffer); voice.cancel(); await delay(0); assert.equal(voice.draft, null); assert.equal(voice.recording, false);
});

test('native chat upgrade: real private sharing, stickers, reactions, reply, expressions, consent, media, preferences and search', { timeout: 60000 }, async t => {
  const app = await createApp({ dbPath: ':memory:' }); const address = await app.listen(0, '127.0.0.1');
  const first = nativeRuntime(), second = nativeRuntime(); const a = first.chat, b = second.chat;
  t.after(async () => { a.dispose(); b.dispose(); await delay(60); await app.close(); });
  await a.initialize(); await b.initialize();
  await a.saveServer(`http://127.0.0.1:${address.port}`); await b.saveServer(`http://127.0.0.1:${address.port}`);
  await a.authenticate('upgrade_native_a', 'password123', '原生甲', true); await b.authenticate('upgrade_native_b', 'password123', '原生乙', true);
  await until(() => a.connected && b.connected, 'SSE missing');
  await friendPair(a,b); await until(() => a.bothPresent && b.bothPresent, 'presence missing');
  a.changeText('正常共享草稿'); await until(() => b.peerText === '正常共享草稿', 'shared draft missing');
  await a.setDraftSharing(false); a.changeText('未发送的私密文字'); await delay(180);
  assert.notEqual(b.peerText, '未发送的私密文字'); assert.equal(b.peerSharing, false);
  const privateConversation = a.current; a.leaveConversation(); await a.openConversation(privateConversation); await delay(160);
  assert.equal(a.shareDraft, false, 're-entering silently resumed a private draft'); assert.notEqual(b.peerText, '未发送的私密文字');
  await assert.rejects(() => a.api.request(`/conversations/${a.current.id}/draft`, 'POST', JSON.stringify({ clientId: a.api.clientId, text: '绕过界面的私密文字', revision: 99999 })), /私密|暂停|共享/);
  await a.setDraftSharing(true); await until(() => b.peerText === '未发送的私密文字', 'resume did not share current text');
  const conversation = a.current.id;
  a.selectSticker('jelly-hug'); a.changeText('抱抱贴纸说明');
  assert.equal((await a.api.request(`/conversations/${conversation}/messages`)).messages.length, 0, 'sticker selection auto-sent');
  await a.send(); await until(() => b.latestPeer?.stickerId === 'jelly-hug', 'sticker not received');
  const original = a.latestOwn; assert.equal(original.kind, 'sticker'); assert.equal(a.stickerDraft, '');
  await b.reactToMessage(b.latestPeer, 'doodle-kiss'); await until(() => a.latestOwn?.reactions?.[0]?.emoji === 'doodle-kiss', 'reaction not enriched');
  await b.reactToMessage(b.latestPeer, 'jelly-happy'); await until(() => a.latestOwn?.reactions?.[0]?.emoji === 'jelly-happy', 'reaction did not replace');
  await until(() => b.latestPeer?.reactions?.[0]?.emoji === 'jelly-happy', 'reacting client not updated');
  await b.reactToMessage(b.latestPeer, 'jelly-happy'); await until(() => !a.latestOwn?.reactions?.length, 'reaction did not remove');
  b.setReply(b.latestPeer); b.changeText('接住你的贴纸'); await b.send(); await until(() => a.latestPeer?.replyTo?.id === original.id, 'formal reply target missing');
  await a.addExpression('sticker', 'jelly-hug', '接住你'); await b.loadChatExtras(); assert.equal(b.expressions[0].value, 'jelly-hug');
  const expression = b.expressions[0]; await b.deleteExpression(expression); await b.loadChatExtras(); assert.equal(b.expressions.length, 1, 'nonowner deleted shared expression');
  await a.deleteExpression(a.expressions[0]); await b.loadChatExtras(); assert.equal(b.expressions.length, 0);
  await a.addCodeword('晚安', 'moon'); await b.loadChatExtras(); assert.equal(b.codewords[0].enabled, false);
  await b.acceptCodeword(b.codewords[0]); await a.loadChatExtras(); assert.equal(a.codewords[0].enabled, true);
  a.changeText('晚安'); await a.send(); assert.equal(a.latestOwn.effect, 'moon');
  await a.liveReaction('doodle-hug'); await until(() => b.revealSticker === 'doodle-hug', 'ephemeral feedback missing');
  const imageBytes = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#7568dc' } }).png().toBuffer();
  await a.uploadChatMedia(imageBytes.buffer.slice(imageBytes.byteOffset, imageBytes.byteOffset + imageBytes.byteLength), 'image');
  assert.equal(a.attachmentDrafts[0].kind, 'image'); const imageId = a.attachmentDrafts[0].id;
  a.changeText('图片说明'); await a.send(); assert.equal(a.latestOwn.media[0].id, imageId); assert.equal(a.latestOwn.kind, 'image');
  assert.ok((await b.chatBinary(imageId)).byteLength > 0);
  const { pcmWave } = first.load('network/ChatVoice'); const wav = pcmWave([new ArrayBuffer(32000)], 32000);
  await a.uploadChatMedia(wav, 'voice'); a.changeText('一秒语音'); await a.send(); assert.equal(a.latestOwn.kind, 'voice'); assert.equal(a.latestOwn.media[0].durationMs, 1000);
  await Promise.all([a.favoriteSticker('jelly-ok'), a.rememberSticker('doodle-thanks'), a.rememberSticker('jelly-catch')]); await a.setChatLayout('paper'); await a.loadChatPreferences(); assert.equal(a.chatPreferences.layout, 'paper'); assert.ok(a.chatPreferences.favoriteStickers.includes('jelly-ok'));
  assert.ok(a.chatPreferences.recentStickers.includes('doodle-thanks') && a.chatPreferences.recentStickers.includes('jelly-catch'), 'rapid native picks lost recent expressions');
  await b.loadChatPreferences(); assert.equal(b.chatPreferences.layout, 'paper'); assert.equal(b.chatPreferences.favoriteEmoji.length, 0);
  await b.searchConversation('贴纸说明'); assert.equal(b.chatSearch.length, 1);
  await b.locateChatMessage(original.id, b.chatSearchQuery); assert.ok(b.messages.some(message => message.id === original.id)); assert.equal(b.historyFromSearch, false); assert.equal(b.historyQuery, '贴纸说明');
  b.returnLive(); await b.locateChatMessage(original.id); assert.equal(b.historyQuery, '', 'reply navigation retained an earlier search highlight');
  const before = (await a.api.request(`/conversations/${conversation}/messages`)).messages.length;
  await a.logout(); assert.equal(a.attachmentDrafts.length, 0); assert.equal(a.shareDraft, true); assert.equal(a.latestOwn, null); assert.equal(a.chatPreferences.favoriteEmoji.length, 0);
  assert.equal((await b.api.request(`/conversations/${conversation}/messages`)).messages.length, before, 'ephemeral/private actions entered history');
});
