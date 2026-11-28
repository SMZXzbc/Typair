import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createHuaweiPush } from '../server/huawei-push.mjs';

// Operator-only test to an explicitly named, recently registered own device.
// This does not create messages, friends or an unauthenticated testing endpoint.
const args = process.argv.slice(2), username = args[args.indexOf('--user') + 1];
if (!args.includes('--user') || !username || process.env.HUAWEI_PUSH_TEST_MESSAGE !== 'true') throw new Error('仅允许测试环境，需 --user 指定本人测试账号');
const sender = createHuaweiPush();
if (!sender) throw new Error('PUSH_NOT_CONFIGURED');
const db = new DatabaseSync(resolve(process.env.DATA_DIR || process.env.CHAT_ING_DATA_DIR || 'data', 'chat-ing.sqlite'), { readOnly: true });
try {
  const devices = db.prepare('SELECT p.* FROM push_devices p JOIN users u ON u.id=p.user_id JOIN sessions s ON s.token_hash=p.session_hash WHERE u.username=? AND s.expires_at>? AND p.updated_at>?').all(username, Date.now(), Date.now() - 15 * 60_000);
  if (devices.length !== 1) throw new Error('需且仅需一个最近注册的测试设备');
  const device = devices[0];
  const conversation = db.prepare("SELECT c.id FROM conversations c JOIN members m ON m.conversation_id=c.id JOIN friendships f ON f.pair_key=c.friend_key WHERE m.user_id=? AND c.type='friend' AND c.status='active' LIMIT 1").get(device.user_id);
  if (!conversation) throw new Error('没有可用于测试点击跳转的好友会话');
  const result = await sender.send({ token: device.token, profileId: device.profile_id, userId: device.user_id, conversationId: conversation.id,
    messageId: 'push-selftest-' + randomUUID(), notifyId: 424242, selfTest: true });
  console.log(JSON.stringify({ ...result, channel: 'Huawei Push Kit V3', selfTest: true, conversationId: conversation.id }));
  if (!result.ok) process.exitCode = 1;
} finally { db.close(); }
