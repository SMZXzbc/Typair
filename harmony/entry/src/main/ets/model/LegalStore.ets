import { preferences } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';
import { LEGAL_VERSION } from './LegalContent';
export interface ConsentAck { policyVersion:string; termsVersion:string; ageBand:string; privacy:boolean; terms:boolean; }
@Observed
export class LegalStore {
  ready:boolean=false;
  accepted:boolean=false;
  document:string='';
  ageBand:string='';
  privacyChecked:boolean=false;
  termsChecked:boolean=false;
  acceptedAt:string='';
  error:string='';
  private pref:preferences.Preferences|null=null;
  async initialize(context:common.UIAbilityContext|null):Promise<void>{
    if(this.ready){return;}
    if(context){
      try{this.pref=await preferences.getPreferences(context,{name:'typair_legal'});
        const version=this.pref.getSync('policyVersion','') as string;
        const ageBand=this.pref.getSync('ageBand','') as string;
        this.acceptedAt=this.pref.getSync('acceptedAt','') as string;
        this.accepted=version===LEGAL_VERSION && ageBand==='adult' && !!this.acceptedAt;
      }catch(_){this.error='同意记录暂不可读取，请重新选择；本次不会自动恢复登录。';}
    }
    this.ready=true;
  }
  receipt():ConsentAck|null{return this.accepted?{policyVersion:LEGAL_VERSION,termsVersion:LEGAL_VERSION,ageBand:'adult',privacy:true,terms:true}:null;}
  resetSelection():void{this.ageBand='';this.privacyChecked=false;this.termsChecked=false;this.error='';}
  canAccept():boolean{return this.ageBand==='adult'&&this.privacyChecked&&this.termsChecked;}
  async accept():Promise<boolean>{
    this.error='';
    if(!this.canAccept()){this.error=this.ageBand&&this.ageBand!=='adult'?'未成年人须先完成身份核验及适用监护人同意，当前暂不能开通。':'请如实选择年龄范围，并主动同意隐私政策和用户协议。';return false;}
    this.acceptedAt=new Date().toISOString();
    if(this.pref){try{this.pref.putSync('policyVersion',LEGAL_VERSION);this.pref.putSync('ageBand',this.ageBand);this.pref.putSync('acceptedAt',this.acceptedAt);await this.pref.flush();}catch(_){this.error='本次同意记录未能保存，下次打开需重新确认。';}}
    this.accepted=true;return true;
  }
  async withdraw():Promise<void>{
    this.accepted=false;this.acceptedAt='';this.document='';this.resetSelection();
    if(this.pref){this.pref.putSync('policyVersion','');this.pref.putSync('acceptedAt','');this.pref.putSync('ageBand','');await this.pref.flush();}
  }
}
export const legal:LegalStore=new LegalStore();
