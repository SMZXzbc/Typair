import { createHash, createHmac, randomUUID } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// ACS3 signing: https://help.aliyun.com/zh/sdk/product-overview/v3-request-structure-and-signature
export function signedSmsRequest(config, phone, code, { date = new Date(), nonce = randomUUID() } = {}) {
  const body = Object.entries({ PhoneNumbers: phone, SignName: config.signName, TemplateCode: config.templateCode, TemplateParam: JSON.stringify({ code }) })
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => `${encode(key)}=${encode(value)}`).join('&');
  const headers = {
    'content-type': 'application/x-www-form-urlencoded', host: 'dysmsapi.aliyuncs.com',
    'x-acs-action': 'SendSms', 'x-acs-content-sha256': digest(body),
    'x-acs-date': date.toISOString().replace(/\.\d{3}Z$/, 'Z'), 'x-acs-signature-nonce': nonce, 'x-acs-version': '2017-05-25'
  };
  if (config.securityToken) headers['x-acs-security-token'] = config.securityToken;
  const keys = Object.keys(headers).sort(), signedHeaders = keys.join(';');
  const canonicalHeaders = keys.map(key => `${key}:${headers[key].trim()}\n`).join('');
  const canonical = ['POST', '/', '', canonicalHeaders, signedHeaders, digest(body)].join('\n');
  const signature = createHmac('sha256', config.accessKeySecret).update('ACS3-HMAC-SHA256\n' + digest(canonical)).digest('hex');
  headers.authorization = `ACS3-HMAC-SHA256 Credential=${config.accessKeyId},SignedHeaders=${signedHeaders},Signature=${signature}`;
  return { url: 'https://dysmsapi.aliyuncs.com/', method: 'POST', headers, body };
}

export function createAliyunSms(env, fetcher = fetch) {
  if (env.IDENTITY_PROVIDER && env.IDENTITY_PROVIDER !== 'aliyun-sms') throw new Error('IDENTITY_PROVIDER_INVALID');
  if (!env.IDENTITY_PROVIDER) return null;
  const config = { accessKeyId: env.ALIYUN_SMS_ACCESS_KEY_ID, accessKeySecret: env.ALIYUN_SMS_ACCESS_KEY_SECRET,
    signName: env.ALIYUN_SMS_SIGN_NAME, templateCode: env.ALIYUN_SMS_TEMPLATE_CODE, securityToken: env.ALIYUN_SMS_SECURITY_TOKEN };
  if (Object.values({ ...config, securityToken: 'optional' }).some(value => !value?.trim()) || !/^SMS_\d+$/.test(config.templateCode)) throw new Error('IDENTITY_SMS_CONFIG_INVALID');
  return { async send(phone, code) {
    const { url, ...request } = signedSmsRequest(config, phone, code);
    const response = await fetcher(url, { ...request, signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!response.ok) throw new Error('SMS_UNAVAILABLE');
    const text = await response.text();
    if (text.length > 32_768) throw new Error('SMS_UNAVAILABLE');
    const payload = JSON.parse(text);
    if (payload.Code !== 'OK') throw new Error('SMS_UNAVAILABLE');
  } };
}
