import { readFileSync } from 'node:fs';
import { createPrivateKey, constants, sign } from 'node:crypto';

const audience = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

// Service-account keys stay on the server. A missing configuration disables cloud
// push; a partial/invalid configuration fails startup instead of silently losing it.
export function createHuaweiPush(env = process.env, transport = fetch) {
  if (!env.HUAWEI_PUSH_PROJECT_ID && !env.HUAWEI_PUSH_SERVICE_ACCOUNT_FILE) return null;
  const projectId = env.HUAWEI_PUSH_PROJECT_ID;
  if (!/^\d{5,64}$/.test(projectId ?? '') || !env.HUAWEI_PUSH_SERVICE_ACCOUNT_FILE) throw new Error('HUAWEI_PUSH_CONFIG_INCOMPLETE');
  let account, key;
  try {
    account = JSON.parse(readFileSync(env.HUAWEI_PUSH_SERVICE_ACCOUNT_FILE, 'utf8'));
    key = createPrivateKey(account.private_key);
    if (!account.key_id || !account.sub_account || key.asymmetricKeyType !== 'rsa') throw new Error();
    if (account.project_id && String(account.project_id) !== projectId) throw new Error();
  } catch { throw new Error('HUAWEI_PUSH_SERVICE_ACCOUNT_INVALID'); }
  let cached = '', expires = 0;
  function jwt() {
    const seconds = Math.floor(Date.now() / 1000);
    if (seconds < expires - 120) return cached;
    expires = seconds + 3600;
    const data = `${encode({ alg: 'PS256', typ: 'JWT', kid: account.key_id })}.${encode({ aud: audience, iss: account.sub_account, iat: seconds, exp: expires })}`;
    cached = `${data}.${sign('sha256', Buffer.from(data), { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }).toString('base64url')}`;
    return cached;
  }
  return {
    async send(notice, signal) {
      const selfTest = notice.selfTest === true && env.HUAWEI_PUSH_TEST_MESSAGE === 'true';
      const notification = {
        category: 'IM', title: selfTest ? 'Typair 推送测试' : 'Typair', body: selfTest ? '关闭应用后的提醒测试，点击查看聊天' : '你收到了一条好友消息',
        profileId: notice.profileId, appMessageId: notice.messageId,
        notifyId: notice.notifyId, foregroundShow: false,
        clickAction: { actionType: 0, data: { typairNotice: true, conversationId: notice.conversationId, noticeUserId: notice.userId, messageId: notice.messageId } }
      };
      try {
        const response = await transport(`https://push-api.cloud.huawei.com/v3/${projectId}/messages:send`, {
          method: 'POST', headers: { Authorization: `Bearer ${jwt()}`, 'Content-Type': 'application/json', 'push-type': '0' },
          body: JSON.stringify({ payload: { notification }, target: { token: [notice.token] }, pushOptions: { ttl: 3600, testMessage: env.HUAWEI_PUSH_TEST_MESSAGE === 'true' } }),
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000)
        });
        const result = await response.json().catch(() => ({}));
        const code = String(result.code ?? 'HTTP_' + response.status);
        if (response.ok && code === '80000000') return { ok: true };
        if (['80200001', '80200003', '80200005'].includes(code)) expires = 0;
        // A single token is sent per request, so a token rejection is unambiguous.
        return { ok: false, invalidToken: code === '80300007', retry: response.status === 429 || response.status >= 500 || ['80000001', '80200001', '80200003', '80200005'].includes(code), code };
      } catch { return { ok: false, retry: true, code: 'PUSH_NETWORK' }; }
    }
  };
}
