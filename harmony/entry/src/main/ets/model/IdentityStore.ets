import { ChatStore } from './ChatStore';

export interface IdentityStatus { required: boolean; configured: boolean; provider: string; verified: boolean; maskedPhone: string; verifiedAt: string | null; ageVerified: boolean; }
interface IdentityChallenge { challengeId: string; expiresAt: number; retryAfter: number; }

@Observed
export class IdentityStore {
  loaded: boolean = false;
  status: IdentityStatus = {required:false,configured:false,provider:'',verified:false,maskedPhone:'',verifiedAt:null,ageVerified:false};
  busy: boolean = false;
  error: string = '';
  notice: string = '';
  challengeId: string = '';
  retryAt: number = 0;
  private epoch: number = 0;
  private request: number = 0;
  private chat: ChatStore;
  constructor(chat: ChatStore) { this.chat = chat; }
  reset(): void { ++this.epoch; this.loaded=false; this.busy=false; this.error=''; this.notice=''; this.challengeId=''; this.retryAt=0; this.status={required:false,configured:false,provider:'',verified:false,maskedPhone:'',verifiedAt:null,ageVerified:false}; }
  async load(): Promise<IdentityStatus> {
    const epoch=this.epoch,session=this.chat.sessionRevision(),request=++this.request;
    const status=await this.chat.profileRequest<IdentityStatus>('/account/identity');
    if(epoch===this.epoch && request===this.request && session===this.chat.sessionRevision() && this.chat.user){this.status=status;this.loaded=true;this.error='';}
    return status;
  }
  async send(phone: string, consent: boolean): Promise<void> {
    if(this.busy || !this.chat.user){return;}
    if(!this.status.configured){this.error='身份核验通道尚未开通，请稍后重试或联系支持';return;}
    if(!/^1[3-9]\d{9}$/.test(phone.trim())){this.error='请输入有效的中国大陆手机号';return;}
    if(!consent){this.error='请先阅读手机号用途说明并主动同意';return;}
    if(Date.now()<this.retryAt){this.error='请等待一分钟后再获取验证码';return;}
    const epoch=this.epoch,session=this.chat.sessionRevision();this.busy=true;this.error='';this.notice='';
    try {
      const result=await this.chat.socialRequest<IdentityChallenge>('/account/identity/send',JSON.stringify({phone:phone.trim(),consent:true}));
      if(epoch!==this.epoch || session!==this.chat.sessionRevision()){return;}
      this.challengeId=result.challengeId;this.retryAt=Date.now()+Math.max(60,result.retryAfter||60)*1000;this.notice='验证码已发送，请查看手机短信';
    } catch(error){if(epoch===this.epoch && session===this.chat.sessionRevision()){this.error=(error as Error).message || '验证码发送未完成';}}
    finally{if(epoch===this.epoch && session===this.chat.sessionRevision()){this.busy=false;}}
  }
  async verify(code: string): Promise<void> {
    if(this.busy || !this.chat.user){return;}
    if(!this.challengeId || !/^\d{4,8}$/.test(code.trim())){this.error='请先获取短信并填写收到的验证码';return;}
    const epoch=this.epoch,session=this.chat.sessionRevision();this.busy=true;this.error='';
    try {
      const status=await this.chat.socialRequest<IdentityStatus>('/account/identity/verify',JSON.stringify({challengeId:this.challengeId,code:code.trim()}));
      if(epoch!==this.epoch || session!==this.chat.sessionRevision()){return;}
      this.status=status;this.loaded=true;this.challengeId='';this.notice='手机号核验完成';
      await this.chat.prepareAccountAccess();
    } catch(error){if(epoch===this.epoch && session===this.chat.sessionRevision()){this.error=(error as Error).message || '核验未完成，请重试';}}
    finally{if(epoch===this.epoch && session===this.chat.sessionRevision()){this.busy=false;}}
  }
}
