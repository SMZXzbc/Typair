import policy from '../web/legal/policies.json' with {type:'json'};
export const LEGAL_VERSION=policy.version;
export function createLegal(ctx,{enforced=false}={}){
  const {db,query,run,fail,readBody,ok,revoke}=ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS account_consents(user_id TEXT PRIMARY KEY REFERENCES users(id),policy_version TEXT NOT NULL,terms_version TEXT NOT NULL,age_band TEXT NOT NULL,accepted_at TEXT NOT NULL);`);
  function validate(value){
    if(!enforced&&!value)return;
    if(!value||value.policyVersion!==LEGAL_VERSION||value.termsVersion!==LEGAL_VERSION||value.privacy!==true||value.terms!==true)fail(428,'CONSENT_REQUIRED','请先阅读并主动同意当前隐私政策和用户协议');
    if(!['adult','minor','child'].includes(value.ageBand))fail(400,'AGE_REQUIRED','请如实选择年龄范围');
    if(value.ageBand!=='adult')fail(403,'MINOR_VERIFICATION_REQUIRED','未成年人须先完成身份核验及适用监护人同意，当前核验通道尚未开通；请联系operator@example.com');
  }
  function record(userId,value){
    validate(value);if(!value)return;
    run(`INSERT INTO account_consents VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET policy_version=excluded.policy_version,terms_version=excluded.terms_version,age_band=excluded.age_band,accepted_at=excluded.accepted_at`,userId,LEGAL_VERSION,LEGAL_VERSION,value.ageBand,new Date().toISOString());
  }
  function requireConsent(request,userId){
    if(!enforced)return;
    const path=new URL(request.url,'http://local').pathname;
    if(['/api/account/consent','/api/account/consent/withdraw','/api/auth/logout','/api/account/security','/api/account/close'].includes(path))return;
    const consent=query('SELECT * FROM account_consents WHERE user_id=?',userId);
    if(!consent||consent.policy_version!==LEGAL_VERSION||consent.terms_version!==LEGAL_VERSION)fail(428,'CONSENT_REQUIRED','请重新阅读并同意当前隐私政策和用户协议');
    if(consent.age_band!=='adult')fail(403,'MINOR_VERIFICATION_REQUIRED','当前账号尚未完成未成年人开通核验');
  }
  async function publicRoute(request,response,url){
    if(url.pathname==='/api/legal/status'&&request.method==='GET'){
      ok(response,{policyVersion:LEGAL_VERSION,termsVersion:LEGAL_VERSION,operator:policy.operator,email:policy.email,region:policy.region,minorVerificationAvailable:false,enforced,links:policy.documents.map(doc=>({id:doc.id,title:doc.title,url:`/legal/${doc.id}.html`}))});return true;
    }
    return false;
  }
  async function route(request,response,url,auth){
    if(url.pathname==='/api/account/consent'&&request.method==='GET'){
      const row=query('SELECT policy_version,terms_version,age_band,accepted_at FROM account_consents WHERE user_id=?',auth.userId);
      ok(response,{requiredVersion:LEGAL_VERSION,consent:row?{policyVersion:row.policy_version,termsVersion:row.terms_version,ageBand:row.age_band,acceptedAt:row.accepted_at}:null});return true;
    }
    if(url.pathname==='/api/account/consent'&&request.method==='POST'){
      const body=await readBody(request);record(auth.userId,body);ok(response,{ok:true,version:LEGAL_VERSION});return true;
    }
    if(url.pathname==='/api/account/consent/withdraw'&&request.method==='POST'){
      await readBody(request);run('DELETE FROM account_consents WHERE user_id=?',auth.userId);run('DELETE FROM sessions WHERE user_id=?',auth.userId);revoke(auth.userId);ok(response,{ok:true});return true;
    }
    return false;
  }
  return {validate,record,requireConsent,publicRoute,route};
}
