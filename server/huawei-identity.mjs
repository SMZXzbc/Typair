import { createHash, createPublicKey, verify, constants } from 'node:crypto';

const ISSUER = 'https://accounts.huawei.com';
const KEYS_URL = 'https://oauth-login.cloud.huawei.com/oauth2/v3/certs';
export const identityHash = (clientId, subject) => createHash('sha256').update(JSON.stringify([ISSUER,clientId,subject])).digest('hex');

export function createHuaweiIdentity(options = {}) {
  const clientId = options.clientId ?? process.env.HUAWEI_ACCOUNT_CLIENT_ID ?? '';
  if (!clientId) return null;
  if (!/^\d{5,64}$/.test(clientId)) throw new Error('HUAWEI_ACCOUNT_CLIENT_ID_INVALID');
  let keys = [], loadedAt = 0, loading;
  const clock = options.now ?? Date.now;
  async function fetchKeys() {
    if (options.getKeys) return options.getKeys(); // Trusted in-process test dependency only.
    const response = await fetch(KEYS_URL,{signal:AbortSignal.timeout(8000),redirect:'error'});
    if (!response.ok) throw new Error('HUAWEI_KEYS_UNAVAILABLE');
    const body = await response.text();
    if (body.length > 128_000) throw new Error('HUAWEI_KEYS_UNAVAILABLE');
    return JSON.parse(body);
  }
  async function keyFor(kid) {
    const refresh = !loadedAt || clock()-loadedAt>3600_000 || (!keys.some(k=>k.kid===kid) && clock()-loadedAt>10_000);
    if (refresh) {
      if (!loading) loading = fetchKeys().then(result=>{
        if (!Array.isArray(result.keys) || result.keys.length>32) throw new Error('HUAWEI_KEYS_UNAVAILABLE');
        keys=result.keys.filter(k=>k.kty==='RSA' && (!k.use||k.use==='sig') && typeof k.kid==='string');loadedAt=clock();
      }).finally(()=>{loading=null;});
      await loading;
    }
    const jwk=keys.find(k=>k.kid===kid);if(!jwk)throw new Error('HUAWEI_PROOF_INVALID');
    const key=createPublicKey({key:jwk,format:'jwk'});
    if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<2048)throw new Error('HUAWEI_PROOF_INVALID');
    return key;
  }
  return {
    async verify(token, nonceHash) {
      if(typeof token!=='string'||token.length>16384)throw new Error('HUAWEI_PROOF_INVALID');
      const parts=token.split('.');if(parts.length!==3||parts.some(p=>!p||!/^[A-Za-z0-9_-]+$/.test(p)))throw new Error('HUAWEI_PROOF_INVALID');
      let header, claims;
      try { header=JSON.parse(Buffer.from(parts[0],'base64url'));claims=JSON.parse(Buffer.from(parts[1],'base64url')); }
      catch { throw new Error('HUAWEI_PROOF_INVALID'); }
      if(!header||!claims||!['RS256','PS256'].includes(header.alg)||typeof header.kid!=='string'||header.kid.length>256||header.crit)throw new Error('HUAWEI_PROOF_INVALID');
      const key=await keyFor(header.kid), keyOptions=header.alg==='PS256'?{key,padding:constants.RSA_PKCS1_PSS_PADDING,saltLength:32}:{key,padding:constants.RSA_PKCS1_PADDING};
      if(!verify('sha256',Buffer.from(parts[0]+'.'+parts[1]),keyOptions,Buffer.from(parts[2],'base64url')))throw new Error('HUAWEI_PROOF_INVALID');
      const now=Math.floor(clock()/1000);
      if(claims.iss!==ISSUER||claims.aud!==clientId||claims.azp!==undefined&&claims.azp!==clientId||!Number.isSafeInteger(claims.exp)||!Number.isSafeInteger(claims.iat)||claims.exp<=now||claims.iat>now+30||claims.iat<now-330||claims.exp<=claims.iat||claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>now+30)||typeof claims.sub!=='string'||!claims.sub||claims.sub.length>256||/[\s\x00-\x1f]/.test(claims.sub)||typeof claims.nonce!=='string'||createHash('sha256').update(claims.nonce).digest('hex')!==nonceHash)throw new Error('HUAWEI_PROOF_INVALID');
      return identityHash(clientId,claims.sub);
    }
  };
}
