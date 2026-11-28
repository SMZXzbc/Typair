// Isolated test key: never used by the app's production verifier or real Huawei accounts.
import { generateKeyPairSync, sign, constants } from 'node:crypto';
export const clientId = '123456789012345';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test-only-huawei', use: 'sig', alg: 'RS256' }] };
export function idToken(nonce, subject = 'isolated-huawei-owner', claims = {}, header = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = { alg: 'RS256', kid: 'test-only-huawei', typ: 'JWT', ...header };
  const input = Buffer.from(JSON.stringify(head)).toString('base64url') + '.' + Buffer.from(JSON.stringify({ iss: 'https://accounts.huawei.com', aud: clientId, sub: subject, nonce, iat: now, exp: now + 3600, ...claims })).toString('base64url');
  const key = head.alg === 'PS256' ? { key: privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 } : privateKey;
  return input + '.' + sign('sha256', Buffer.from(input), key).toString('base64url');
}
