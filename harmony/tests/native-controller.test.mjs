// Runs the actual ArkTS model/network sources headlessly against the real local server.
// NetworkKit is bridged to Node fetch; ArkUI rendering, phone lifecycle dispatch, and IME UI are NOT simulated here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../server/app.mjs';

const require = createRequire(import.meta.url);
const developerTools = process.env.CHAT_ING_DEVECO || 'D:/DevEco Studio';
const ts = require(resolve(developerTools, 'tools/hvigor/hvigor-ohos-plugin/node_modules/typescript'));
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../entry/src/main/ets');
const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
async function until(check, reason, timeout = 6000) {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > timeout) throw new Error(reason); await delay(25); }
}

function loadNativeController() {
  const faults = { delayNextPath: '', releaseDelayed: null, queuedResponse: null, failNextSend: false, holdNextSend: false, releaseSend: null, omitTargetOnce: false, rejectNextSend: false, dropNextSend: false };
  class HttpRequest {
    handlers = new Map();
    controller = new AbortController();
    on(event, callback) { this.handlers.set(event, callback); }
    destroy() { this.controller.abort(); }
    async request(url, options) {
      if (options.method === 'POST' && new URL(url).pathname.endsWith('/messages')) {
        if (faults.rejectNextSend) { faults.rejectNextSend = false; return { responseCode: 400, result: JSON.stringify({error:{code:'TEST_REJECT',message:'测试明确拒绝'}}) }; }
        if (faults.dropNextSend) { faults.dropNextSend = false; throw new Error('test: disconnected before commit'); }
      }
      if (faults.holdNextSend && options.method === 'POST' && new URL(url).pathname.endsWith('/messages')) {
        faults.holdNextSend = false;
        await new Promise(resolveGate => { faults.releaseSend = resolveGate; });
      }
      const response = await fetch(url, {
        method: options.method, headers: options.header,
        body: ['GET', 'HEAD'].includes(options.method) ? undefined : options.extraData,
        signal: this.controller.signal
      });
      const value = { responseCode: response.status, result: await response.text() };
      if (faults.omitTargetOnce && new URL(url).searchParams.has('around')) {
        faults.omitTargetOnce = false; const envelope = JSON.parse(value.result); delete envelope.data.targetMessageId; value.result = JSON.stringify(envelope);
      }
      if (faults.delayNextPath && new URL(url).pathname === faults.delayNextPath) {
        faults.delayNextPath = '';
        await new Promise(resolveGate => { faults.releaseDelayed = resolveGate; faults.queuedResponse = value; });
      }
      if (faults.failNextSend && options.method === 'POST' && new URL(url).pathname.endsWith('/messages')) {
        faults.failNextSend = false;
        await delay(80); // Let the SSE acknowledgement arrive before dropping the HTTP response.
        throw new Error('test: HTTP acknowledgement lost');
      }
      return value;
    }
    async requestInStream(url, options) {
      const response = await fetch(url, { headers: options.header, signal: this.controller.signal });
      if (response.status !== 200) return response.status;
      for await (const bytes of response.body) {
        // Split every chunk at arbitrary byte boundaries to exercise streaming UTF-8 decoding.
        for (let offset = 0; offset < bytes.byteLength; offset += 7) {
          const slice = bytes.slice(offset, offset + 7);
          this.handlers.get('dataReceive')?.(slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength));
        }
      }
      this.handlers.get('dataEnd')?.();
      return response.status;
    }
  }
  const kits = {
    '@kit.NetworkKit': { http: { createHttp: () => new HttpRequest(), RequestMethod: { GET: 'GET', POST: 'POST' }, HttpDataType: { STRING: 0 } } },
    '@kit.ArkTS': { util: { generateRandomUUID: randomUUID, TextDecoder: { create: () => { const decoder = new TextDecoder(); return { decodeToString: (bytes, options) => decoder.decode(bytes, options) }; } } } },
    '@kit.ArkData': { preferences: {} },
    '@kit.AbilityKit': {},
    '@kit.AccessibilityKit': { accessibility: { isAnimationReduceEnabledSync: () => false, onAnimationReduceStateChange: () => {}, offAnimationReduceStateChange: () => {} } },
    '@kit.BasicServicesKit': { deviceInfo: { sdkApiVersion: 26 } }
  };
  const context = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, Observed: value => value });
  const cache = new Map();
  cache.set(resolve(sourceRoot, 'network/ServiceEndpoint.ets'), { exports: {
    ServiceEndpoint: Object.freeze({ production: false, origin: 'http://127.0.0.1:4317' })
  } });
  function load(path) {
    if (cache.has(path)) return cache.get(path).exports;
    const source = readFileSync(path, 'utf8');
    const output = ts.transpileModule(source, { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true
    } }).outputText;
    const module = { exports: {} };
    cache.set(path, module);
    const localRequire = name => {
      if (kits[name]) return kits[name];
      if (name.startsWith('.')) return load(resolve(dirname(path), `${name}.ets`));
      throw new Error(`Unsupported native import: ${name}`);
    };
    const invoke = vm.runInContext(`(function(require,module,exports){${output}\n})`, context, { filename: path });
    invoke(localRequire, module, module.exports);
    return module.exports;
  }
  const { ChatStore } = load(resolve(sourceRoot, 'model/ChatStore.ets'));
  return { store: new ChatStore(), faults };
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
test('native ArkTS controller + streaming client: real two-account protocol and race recovery', { timeout: 45000 }, async t => {
  const app = await createApp({ dbPath: ':memory:' });
  const address = await app.listen(0, '127.0.0.1');
  const first = loadNativeController();
  const second = loadNativeController();
  const a = first.store;
  const b = second.store;
  t.after(async () => { a.dispose(); b.dispose(); await delay(50); await app.close(); });
  await a.initialize(); await b.initialize();
  await a.saveServer(`http://127.0.0.1:${address.port}`);
  await b.saveServer(`http://127.0.0.1:${address.port}`);
  await a.authenticate('native_alice', 'password123', '阿梨', true);
  await b.authenticate('native_bob', 'password123', '小蓝', true);
  await until(() => a.connected && b.connected, 'native SSE did not connect');
  assert.notEqual(a.user.id, b.user.id);
  await a.findUsers('native_b');
  assert.equal(a.userSearchFinished, true);
  assert.equal(a.searchResults.length, 0);
  await a.findUsers(' NATIVE_BOB ');
  assert.equal(a.searchResults.length, 1);
  assert.equal(a.searchResults[0].id, b.user.id);
  a.clearUserSearch();
  assert.equal(a.searchResults.length, 0);
  assert.equal(a.userSearchFinished, false);
  await a.requestFriend(b.user.id);
  await until(() => b.incoming.length === 1, 'friend request was not delivered');
  await b.answerRequest(b.incoming[0].id, true);
  await until(() => a.friends.length === 1 && b.friends.length === 1, 'friendship did not update');
  await a.openFriend(b.user.id); await b.openFriend(a.user.id);
  await until(() => a.bothPresent && b.bothPresent, 'live presence did not converge');

  a.changeText('你好，中文 🌟');
  await until(() => b.peerText === '你好，中文 🌟', 'UTF-8 draft failed across chunk boundaries');
  a.changeText('你好');
  await until(() => b.peerText === '你好', 'draft deletion was not mirrored');
  a.changeText('这是旧的待同步内容');
  a.changeText('尚未确认的候选文字', true);
  a.setForeground(true); // Presence refresh must not leak composition through an old debounce timer.
  await delay(220);
  assert.notEqual(b.peerText, '尚未确认的候选文字');
  const beforeComposition = await a.api.request(`/conversations/${a.current.id}/messages?limit=60`);
  await a.send();
  const afterComposition = await a.api.request(`/conversations/${a.current.id}/messages?limit=60`);
  assert.equal(beforeComposition.messages.length, afterComposition.messages.length);
  a.changeText('已经确认的第一句话');
  b.changeText('我也正在输入');
  await until(() => b.peerText === '已经确认的第一句话' && a.peerText === '我也正在输入', 'simultaneous input overwrote a participant');
  first.faults.holdNextSend = true;
  const firstSend = a.send();
  await until(() => !!first.faults.releaseSend, 'pending send delay was not installed');
  const fencedRevision = a.drafts.get(a.current.id).revision;
  a.setForeground(true); // Heartbeat/presence refresh while a send is in flight must not publish a newer draft.
  await delay(180);
  assert.equal(a.drafts.get(a.current.id).revision, fencedRevision, 'presence bypassed the pending-send draft fence');
  first.faults.releaseSend(); await firstSend;
  await until(() => b.peerText === '已经确认的第一句话' && !b.peerTyping, 'formal message did not replace draft');
  assert.equal(a.outgoingPreview, null);
  assert.equal(a.ownText, '');
  await b.showHistory();
  assert.equal(b.messages.length, 1);
  assert.equal(b.messages[0].text, '已经确认的第一句话');
  await until(() => !a.bothPresent && !b.bothPresent, 'history view still counted as live');
  a.changeText('第二句，历史页看不到草稿');
  await delay(160);
  assert.notEqual(b.peerText, '第二句，历史页看不到草稿');
  b.returnLive();
  await until(() => b.peerText === '第二句，历史页看不到草稿', 'returning did not restore current draft');
  assert.equal(a.outgoingPreview, null, 'the last confirmed sentence must not reappear above a new draft');
  first.faults.failNextSend = true;
  await a.send();
  assert.equal(a.ownStatus, '已说完', 'lost HTTP response must not undo an SSE-confirmed send');
  await b.showHistory();
  assert.equal(b.messages.length, 2);

  // A history response captured before a new SSE message must not overwrite the appended new message.
  second.faults.delayNextPath = `/api/conversations/${b.current.id}/messages`;
  const delayedHistory = b.loadHistory();
  await until(() => !!second.faults.releaseDelayed, 'history response delay was not installed');
  a.changeText('查询历史期间到达的新消息');
  await a.send();
  await until(() => b.messages.some(message => message.text === '查询历史期间到达的新消息'), 'history SSE append missing');
  second.faults.releaseDelayed(); await delayedHistory;
  assert.equal(b.messages.length, 3, 'stale history response erased a newer SSE message');

  // Last-message snapshots captured before a new formal message must not roll back the retained peer sentence.
  b.returnLive();
  await until(() => a.bothPresent && b.bothPresent, 'presence did not resume');
  second.faults.delayNextPath = `/api/conversations/${b.current.id}`;
  second.faults.releaseDelayed = null;
  const delayedDetail = b.loadDetail(b.current.id, b.viewEpoch);
  await until(() => !!second.faults.releaseDelayed, 'detail response delay was not installed');
  a.changeText('迟到快照不能覆盖这句'); await a.send();
  await until(() => b.peerText === '迟到快照不能覆盖这句', 'new formal peer text missing');
  second.faults.releaseDelayed(); await delayedDetail;
  b.setForeground(false);
  assert.equal(b.peerText, '迟到快照不能覆盖这句');
  b.setForeground(true);
  await until(() => a.bothPresent && b.bothPresent, 'foreground presence failed');

  await a.createRoom();
  const firstRoom = a.current.id;
  await b.joinRoom(a.current.inviteCode);await until(()=>a.current?.requests?.length>0,'room request missing');await a.answerRoomRequest(a.current.requests[0].id,true);
  await until(() => a.bothPresent && b.bothPresent, 'room presence did not converge');
  for (let i = 0; i < 4; i++) {
    a.changeText(`第一房间草稿 ${i}`);
    await until(() => b.peerText === `第一房间草稿 ${i}`, 'room draft failed');
  }
  await a.send();
  second.faults.delayNextPath = `/api/conversations/${b.current.id}`;
  second.faults.releaseDelayed = null;
  const oldActiveSnapshot = b.loadDetail(b.current.id, b.viewEpoch);
  await until(() => !!second.faults.releaseDelayed, 'old active-room snapshot was not captured');
  await a.endRoom();
  await until(() => b.current===null && b.page === 'home', 'room end was not enforced in native peer');
  second.faults.releaseDelayed(); await oldActiveSnapshot;
  assert.equal(b.current,null,'delayed active snapshot resurrected an ended room');
  assert.equal(b.messages.length,0);
  await a.createRoom();
  assert.notEqual(a.current.id, firstRoom);
  await b.joinRoom(a.current.inviteCode);await until(()=>a.current?.requests?.length>0,'room request missing');await a.answerRoomRequest(a.current.requests[0].id,true);
  await until(() => a.bothPresent && b.bothPresent, 'second room presence failed');
  a.changeText('第二房间的新 revision');
  await until(() => b.peerText === '第二房间的新 revision', 'prior-room revision incorrectly fenced the new room');
  b.api.stop();
  await until(() => !a.bothPresent && !b.bothPresent, 'native disconnect did not revoke presence');
  b.api.connect();
  await until(() => a.bothPresent && b.bothPresent && b.peerText === '第二房间的新 revision', 'native reconnect did not restore presence/draft');
  await b.showHistory(); assert.equal(b.messages.length, 0);

  await a.saveProfile('阿梨改名', '🌷', false);
  assert.equal(a.user.nickname, '阿梨改名');
  assert.equal(a.user.animations, false);
  await a.logout();
  assert.equal(a.user, null); assert.equal(a.conversations.length, 0); assert.equal(a.api.token, '');
});

test('native search history locates old hits, pages contiguous context, and fences navigation/account races', { timeout: 60000 }, async t => {
  const app = await createApp({ dbPath: ':memory:' }); const address = await app.listen(0, '127.0.0.1');
  const first = loadNativeController(), second = loadNativeController(), third = loadNativeController();
  const a = first.store, b = second.store, outsider = third.store;
  t.after(async () => { first.faults.releaseDelayed?.(); second.faults.releaseDelayed?.(); third.faults.releaseDelayed?.(); for (const client of [a, b, outsider]) client.dispose(); await delay(80); await app.close(); });
  for (const [index, client] of [a, b, outsider].entries()) {
    await client.initialize(); await client.saveServer(`http://127.0.0.1:${address.port}`);
    await client.authenticate(`native_search_${index}`, 'password123', `搜索${index}`, true);
  }
  await until(() => a.connected && b.connected && outsider.connected, 'search clients did not connect');
  await friendPair(a,b);const room=a.current;b.leaveConversation();
  const messages = [];
  for (let index = 0; index < 160; index++) {
    messages.push(await a.api.request(`/conversations/${room.id}/messages`, 'POST', JSON.stringify({ text: `上下文 ${index} ${index === 70 ? '旧页搜索词' : ''}`, clientMessageId: randomUUID() })));
  }
  const target = messages[70];
  const unreadBefore = (await b.socialRequest('/social/summary')).unreadMessages;
  await b.openMessageHistory(room.id, target.id, '旧页搜索词');
  assert.equal(b.page, 'history'); assert.equal(b.historyTargetId, target.id); assert.equal(b.historyQuery, '旧页搜索词');
  assert.ok(b.messages.some(message => message.id === target.id), 'old search hit missing from loaded window');
  assert.equal(b.messages.length, 60); assert.equal(b.hasMore, true); assert.equal(b.hasNewer, true);
  assert.equal((await b.socialRequest('/social/summary')).unreadMessages, unreadBefore, 'viewing old search context marked unseen newer messages read');
  await b.loadHistory(true); assert.equal(b.messages[0].id, messages[0].id); assert.equal(b.hasMore, false); assert.equal(b.hasNewer, true);
  await b.loadHistory(false, true); assert.equal(b.messages.length, 160); assert.equal(b.hasNewer, false);
  assert.equal(new Set(b.messages.map(message => message.id)).size, 160);
  assert.ok(b.messages.every((message, index, list) => !index || message.sequence > list[index - 1].sequence), 'history order diverged from durable sequence');
  b.returnLive(); assert.equal(b.page, 'social'); assert.equal(b.current, null); assert.equal(b.historyTargetId, '');
  second.faults.omitTargetOnce = true;
  await assert.rejects(() => b.openMessageHistory(room.id, target.id, '旧页搜索词'), /尚不支持消息定位.*重启本地服务/);
  assert.equal(b.messages.length, 0, 'legacy service result was presented as a successful search location');

  // A newly arriving latest message must not create a gap inside an old result window.
  second.faults.delayNextPath = `/api/conversations/${room.id}/messages`; second.faults.releaseDelayed = null;
  const pendingWindow = b.openMessageHistory(room.id, target.id, '旧页搜索词');
  await until(() => !!second.faults.releaseDelayed, 'target response was not held');
  a.changeText('定位期间最新消息'); await a.send();
  second.faults.releaseDelayed(); await pendingWindow;
  assert.equal(b.messages.length, 60); assert.ok(!b.messages.some(message => message.text === '定位期间最新消息'));
  assert.equal(b.hasNewer, true);

  await a.createRoom();const otherRoom=a.current;await b.joinRoom(otherRoom.inviteCode);await until(()=>a.current?.requests?.length>0,'room request missing');await a.answerRoomRequest(a.current.requests[0].id,true);b.leaveConversation(true);
  const otherMessage = await a.api.request(`/conversations/${otherRoom.id}/messages`, 'POST', JSON.stringify({ text: '另一会话命中', clientMessageId: randomUUID() }));
  second.faults.delayNextPath = `/api/conversations/${room.id}/messages`; second.faults.releaseDelayed = null;
  const oldNavigation = b.openMessageHistory(room.id, target.id, '旧页搜索词');
  await until(() => !!second.faults.releaseDelayed, 'old navigation response was not held');
  await b.openMessageHistory(otherRoom.id, otherMessage.id, '另一会话');
  second.faults.releaseDelayed(); await oldNavigation;
  assert.equal(b.current.id, otherRoom.id); assert.equal(b.messages.length, 1); assert.equal(b.historyTargetId, otherMessage.id);
  await assert.rejects(() => outsider.openMessageHistory(room.id, target.id), /权限|会话|访问/);
  assert.equal(outsider.messages.length, 0); assert.equal(outsider.current, null);
  await assert.rejects(() => b.openMessageHistory(otherRoom.id, target.id), /不存在|消息|记录/);
  assert.equal(b.messages.length, 0, 'wrong-conversation locator disclosed stale records');

  second.faults.delayNextPath = `/api/conversations/${room.id}/messages`; second.faults.releaseDelayed = null;
  const oldAccount = b.openMessageHistory(room.id, target.id);
  await until(() => !!second.faults.releaseDelayed, 'old-account search response was not held');
  await b.logout(); await b.authenticate('native_search_new', 'password123', '新账号', true);
  second.faults.releaseDelayed(); await oldAccount;
  assert.equal(b.user.username, 'native_search_new'); assert.equal(b.page, 'home'); assert.equal(b.current, null); assert.equal(b.messages.length, 0);
});

test('native continuous editor shares new drafts before commit, drains FIFO, and parks drafts during explicit recovery', { timeout: 30000 }, async t => {
  const app = await createApp({dbPath:':memory:'}), address = await app.listen(0,'127.0.0.1');
  const first = loadNativeController(), second = loadNativeController(), a = first.store, b = second.store;
  t.after(async()=>{first.faults.releaseSend?.();a.dispose();b.dispose();await delay(80);await app.close();});
  for (const client of [a,b]) { await client.initialize();await client.saveServer(`http://127.0.0.1:${address.port}`); }
  await a.authenticate('native_queue_a','password123','甲',true);await b.authenticate('native_queue_b','password123','乙',true);
  await until(()=>a.connected&&b.connected,'clients missing');await friendPair(a,b);await until(()=>a.bothPresent&&b.bothPresent,'presence missing');
  first.faults.holdNextSend=true;a.changeText('第一句');const pending=a.send();
  await until(()=>!!first.faults.releaseSend,'precommit hold missing');
  assert.equal(a.sentenceNeedsAttention, false, 'an ordinary in-flight send must not show the recovery card');
  assert.equal(a.ownText,'');assert.equal(a.sending,false);a.changeText('');assert.equal(a.drafts.get(a.current.id).awaitingInput,true,'programmatic empty echo must not publish a phantom draft');
  a.changeText('第二句\n换行\n第三行');await until(()=>b.peerText===a.ownText,'new draft was locked behind formal send');
  await a.send();a.changeText('第三句仍在起草');await until(()=>b.peerText==='第三句仍在起草','latest draft missing');
  first.faults.releaseSend();await pending;
  await until(()=>!a.sentenceQueues.get(a.current.id)?.length,'queue did not drain');
  assert.equal(a.outgoingPreview, null, 'confirmed messages must not stay in the composer');
  assert.equal(a.sentenceNeedsAttention, false);
  assert.equal(a.ownText,'第三句仍在起草');await until(()=>b.peerText==='第三句仍在起草','old formal commit erased new draft');
  assert.deepEqual(app.db.prepare('SELECT text FROM messages ORDER BY seq').all().map(row=>row.text),['第一句','第二句\n换行\n第三行']);
  first.faults.rejectNextSend=true;await a.send();assert.equal(a.outgoingPreview.state,'failed');
  assert.equal(a.sentenceNeedsAttention, true);
  a.changeText('后面的草稿');a.editFailedSentence();assert.equal(a.ownText,'第三句仍在起草');
  assert.equal(a.sentenceNeedsAttention, true, 'editing a failed send must keep the return-to-draft action available');
  a.changeText('修订后的句子');await a.send();
  assert.equal(a.ownText,'后面的草稿');await until(()=>b.peerText==='后面的草稿','parked draft was not restored to peer');
  first.faults.dropNextSend=true;await a.send();const id=a.outgoingPreview.id;assert.equal(a.outgoingPreview.state,'unconfirmed');
  assert.equal(a.sentenceNeedsAttention, true);
  a.changeText('重试不覆盖我');await a.retrySentence();assert.equal(a.ownText,'重试不覆盖我');
  const messages=app.db.prepare('SELECT text,client_message_id FROM messages ORDER BY seq').all();
  assert.equal(messages.length,4);assert.equal(messages.at(-1).client_message_id,id);
  assert.deepEqual(messages.map(row=>row.text),['第一句','第二句\n换行\n第三行','修订后的句子','后面的草稿']);
});

test('native confirmed send unlocks the next sentence and late acknowledgements cannot roll it back or block another conversation', { timeout: 30000 }, async t => {
  const app = await createApp({ dbPath: ':memory:' }); const address = await app.listen(0, '127.0.0.1');
  const first = loadNativeController(); const a = first.store;
  t.after(async () => { first.faults.releaseDelayed?.(); first.faults.releaseSend?.(); a.dispose(); await delay(80); await app.close(); });
  await a.initialize(); await a.saveServer(`http://127.0.0.1:${address.port}`); await a.authenticate('native_flow_send', 'password123', '顺畅发送', true);
  await until(() => a.connected, 'flow client did not connect'); await a.openConversation(await durableConversation(a));const conversationId=a.current.id;
  first.faults.delayNextPath = `/api/conversations/${conversationId}/messages`;
  a.changeText('第一句已确认'); const firstSend = a.send();
  await until(() => !!first.faults.releaseDelayed && a.ownStatus === '已说完', 'SSE confirmation or delayed HTTP response missing');
  assert.equal(a.sending, false, 'SSE-confirmed send kept the editor disabled until HTTP timeout');
  a.changeText('第二句的新输入'); assert.equal(a.ownText, '第二句的新输入'); await a.send();
  assert.equal(a.latestOwn.text, '第二句的新输入');
  assert.equal(a.outgoingPreview, null);
  first.faults.releaseDelayed(); await firstSend;
  assert.equal(a.outgoingPreview, null, 'a late acknowledgement must not reopen the composer preview');
  assert.equal(a.lastMessages.get(conversationId).find(message => message.senderId === a.user.id).text, '第二句的新输入');

  first.faults.releaseDelayed = null; first.faults.delayNextPath = `/api/conversations/${conversationId}/messages`;
  a.changeText('第三句已确认'); const lostAcknowledgement = a.send();
  await until(() => !!first.faults.releaseDelayed && a.ownStatus === '已说完', 'third sentence was not confirmed');
  a.changeText('继续写但还没发送的新稿'); first.faults.failNextSend = true; first.faults.releaseDelayed(); await lostAcknowledgement;
  assert.equal(a.ownText, '继续写但还没发送的新稿'); assert.equal(a.ownStatus, '正在输入'); assert.equal(a.error, '', 'an old failed HTTP acknowledgement marked the new draft as failed');

  first.faults.holdNextSend = true; a.changeText('旧会话仍在发送'); const previousConversationSend = a.send();
  await until(() => !!first.faults.releaseSend, 'pending send gate missing'); await a.createRoom();
  assert.equal(a.sending, false, 'a different conversation inherited the old pending-send lock');
  a.changeText('另一会话可以正常说话'); await a.send(); assert.equal(a.latestOwn.text, '另一会话可以正常说话');
  first.faults.releaseSend(); await previousConversationSend;
  assert.equal(a.latestOwn.text, '另一会话可以正常说话'); assert.equal(a.sending, false);
  a.changeText('只在前台点亮'); await a.send(); assert.equal(a.starSide, 'own');
  a.setForeground(false); assert.equal(a.starSide, ''); assert.equal(a.starTimer, -1);
  a.setForeground(true); a.changeText('减弱动态前的确认'); await a.send(); assert.equal(a.starSide, 'own');
  a.reduceListener(true); assert.equal(a.starSide, ''); assert.equal(a.motionAllowed(), false);
  a.changeText('减少动态使用静态确认'); await a.send(); assert.equal(a.starSide, ''); assert.equal(a.ownStatus, '已说完');
  a.reduceListener(false); await a.saveProfile('顺畅发送', '🌙', false);
  a.changeText('系统允许动效时继续播放'); await a.send(); assert.equal(a.starSide, 'own'); assert.equal(a.motionAllowed(), true);
});

test('native sentence challenge accepts a peer invitation and preserves the ordinary chat draft', { timeout: 30000 }, async t => {
  const app = await createApp({ dbPath: ':memory:' });
  const { port } = await app.listen(0,'127.0.0.1');
  const a = loadNativeController().store, b = loadNativeController().store;
  t.after(async () => { a.dispose(); b.dispose(); await app.close(); });
  for (const [index, client] of [a,b].entries()) {
    await client.initialize();
    await client.saveServer(`http://127.0.0.1:${port}`);
    await client.authenticate(`native_challenge_${index}`,'password123',index ? '乙' : '甲',true);
  }
  await until(() => a.connected && b.connected,'native clients did not connect');
  await friendPair(a,b);
  await until(() => a.bothPresent && b.bothPresent && a.challengeReady && b.challengeReady,'challenge entry did not become available');
  a.changeText('要保留的普通聊天草稿');
  assert.equal(await a.playChallenge('start',0,'',true),true);
  await until(() => b.challengeGame?.invited === true,'recipient did not receive the challenge');
  b.setChallengeMode(true);
  assert.equal(await b.playChallenge('accept'),true);
  await until(() => a.challengeGame?.status === 'playing' && a.challengeGame.myTurn,'turn did not switch to the inviter');
  a.challengeText = '一轮';
  assert.equal(await a.playChallenge('turn',2,a.challengeText),true);
  assert.equal(a.challengeText,'');
  await until(() => b.challengeGame?.myTurn === true,'recipient turn did not arrive');
  assert.equal(b.challengeGame.text,'我看一轮月亮');
  assert.equal(b.challengeGap,4);
  assert.equal(b.challengeTotal,50);
  for (let index=0; index<12; index++) {
    const player = index%2 ? a : b;
    await until(() => player.challengeGame?.myTurn === true,'next native turn did not arrive');
    assert.equal(await player.playChallenge('turn',0,'星星'),true);
  }
  await until(() => a.challengeCompleted === 1 && b.challengeCompleted === 1,'both clients did not receive the completed level');
  await b.loadChallengeWorks();
  assert.equal(b.challengeWorks[0].seed,'我看月亮');
  assert.equal(b.challengeWorks[0].moves[0].own,false);
  assert.equal(Array.from(b.challengeWorks[0].text).length,30);
  assert.equal(await b.playChallenge('next'),true);
  await until(() => b.challengeGame?.level === 2 && b.challengeGame?.status === 'playing','unfinished level did not start');
  assert.equal(await b.playChallenge('replay',0,'',false,1),true);
  await until(() => a.challengeGame?.invited && a.challengeGame?.replay,'native replay invitation did not arrive');
  assert.equal(a.challengeGame.replacesActiveGame,true);
  assert.equal(await a.playChallenge('accept'),true);
  await until(() => b.challengeGame?.status === 'playing' && b.challengeGame?.myTurn,'native replay did not start');
  b.changeText('在重玩时也可以聊天');
  await b.send();
  await until(() => a.contextMessages.some(message=>message.text === '在重玩时也可以聊天'),'game chat did not reach the other client');
  b.changeText('可以先看看这句');
  await b.send();
  await until(() => a.challengeChatUnread === 2,'unread game chat did not accumulate');
  assert.equal(a.challengeChatLatest.text,'可以先看看这句');
  assert.equal(b.challengeChatUnread,0);
  a.setChallengeChatOpen(true);
  assert.equal(a.challengeChatUnread,0);
  assert.equal(a.challengeChatLatest,null);
  b.changeText('聊天展开时能直接看见');
  await b.send();
  await until(() => a.contextMessages.some(message=>message.text === '聊天展开时能直接看见'),'chat panel did not receive the next message');
  assert.equal(a.challengeChatUnread,0);
  a.setChallengeChatOpen(false);
  b.changeText('收起后重新提醒');
  await b.send();
  await until(() => a.challengeChatUnread === 1,'unread game chat did not resume');
  assert.equal(a.challengeGame.myTurn,false);
  assert.equal(a.ownText,'要保留的普通聊天草稿');
  for (let index=0; index<13; index++) {
    const player = index%2 ? a : b;
    await until(() => player.challengeGame?.myTurn === true,'next native replay turn did not arrive');
    assert.equal(await player.playChallenge('turn',0,'微风'),true);
  }
  await until(() => a.challengeWorkCount === 2 && b.challengeWorkCount === 2,'replay work count did not arrive');
  assert.equal(a.challengeCompleted,1);
  await b.loadChallengeWorks();
  assert.deepEqual(Array.from(b.challengeWorks,work=>work.attempt),[2,1]);
  assert.equal(await b.playChallenge('next'),true);
  await until(() => a.challengeGame?.level === 2 && a.challengeGame?.invited,'level two invitation did not arrive after replay');
  assert.equal(await a.playChallenge('accept'),true);
  await until(() => [a,b].every(client => client.challengeGame?.level === 2 && client.challengeGame.status === 'playing'),'level two did not start on both devices');
  assert.equal(a.challengeGame.text,'你推开窗');
  a.challengeText = '晚风';
  a.challengeGap = 2;
  assert.equal(await b.playChallenge('replay',0,'',false,1),true);
  await until(() => a.challengeGame?.invited && a.challengeGame?.replay,'second replay invitation did not arrive');
  assert.equal(await a.playChallenge('decline'),true);
  await until(() => [a,b].every(client => client.challengeGame?.level === 2),'declining did not restore level two');
  assert.equal(a.challengeText,'晚风');
  assert.equal(a.challengeGap,2);
  assert.equal(await b.playChallenge('replay',0,'',false,1),true);
  await until(() => a.challengeGame?.invited && a.challengeGame?.replay,'third replay invitation did not arrive');
  assert.equal(await a.playChallenge('accept'),true);
  await until(() => b.challengeGame?.status === 'playing' && b.challengeGame?.replay,'second replay did not start');
  assert.equal(a.challengeText,'');
  b.challengeText = '春风';
  b.challengeGap = 2;
  assert.equal(await a.playChallenge('next'),true);
  await until(() => b.challengeGame?.level === 2 && b.challengeGame?.invited,'level two invitation did not arrive during replay');
  assert.equal(b.challengeGame.replacesActiveGame,true);
  assert.equal(await b.playChallenge('decline'),true);
  await until(() => [a,b].every(client => client.challengeGame?.level === 1 && client.challengeGame.status === 'playing'),'declining did not restore the replay');
  assert.equal(b.challengeText,'春风');
  assert.equal(b.challengeGap,2);
  assert.equal(await a.playChallenge('next'),true);
  await until(() => b.challengeGame?.level === 2 && b.challengeGame?.invited,'second level two invitation did not arrive');
  assert.equal(await b.playChallenge('accept'),true);
  await until(() => [a,b].every(client => client.challengeGame?.level === 2 && client.challengeGame.status === 'playing' && !client.challengeGame.replay),'both devices did not switch back to level two');
  assert.equal(a.challengeGame.text,'你推开窗');
  a.setChallengeMode(false);
  assert.equal(a.challengeChatUnread,0);
  assert.equal(a.ownText,'要保留的普通聊天草稿');
});
