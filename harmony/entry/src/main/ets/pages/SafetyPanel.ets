import { ChatStore } from '../model/ChatStore';
import { SafetyStore, BlockedUser, SafetyReport, SafetyAppeal, ReportCategory } from '../model/SafetyStore';
import { IdentityStore } from '../model/IdentityStore';
import { Paper } from '../model/PaperTheme';
import { AccountSecurityPanel } from './AccountSecurity';
import { legal } from '../model/LegalStore';

@Component
export struct IdentityPanel {
  @ObjectLink vm: ChatStore;
  @ObjectLink identity: IdentityStore;
  @State private phone: string = '';
  @State private code: string = '';
  @State private consent: boolean = false;
  build() {
    Column({space:14}) {
      Text(this.identity.status.verified?'手机号已核验':'核验手机号').fontSize(22).fontColor(Paper.ink).width('100%')
      Text('手机号用于即时通讯身份核验、防止滥用及必要的核验记录。验证码仅用于本次核验，不用于营销。服务端保存手机号掩码及加密摘要，不公开展示完整号码。短信由阿里云发送。').fontSize(13).lineHeight(23).fontColor(Paper.muted).width('100%')
      Text('手机号核验不验证真实年龄；当前未成年人核验与监护人同意通道尚未开放。').fontSize(12).lineHeight(21).fontColor(Paper.muted).width('100%')
      Button('阅读隐私政策').fontSize(13).fontColor(Paper.purple).backgroundColor(Color.Transparent).onClick(()=>{legal.document='privacy';})
      if(this.identity.status.verified){
        Text(this.identity.status.maskedPhone).fontSize(17).fontColor(Paper.ink).width('100%')
      } else if(!this.identity.loaded){
        Text('正在确认身份核验状态，请重新检查后继续。').fontSize(13).fontColor(Paper.muted)
      } else if(!this.identity.status.configured){
        Text('身份核验通道尚未开通。当前无法发送验证码或开始聊天，可联系支持或管理账号。').fontSize(14).lineHeight(24).fontColor(Paper.ink).width('100%')
      } else {
        TextInput({placeholder:'中国大陆手机号',text:this.phone}).type(InputType.PhoneNumber).maxLength(11).height(48).onChange((value:string)=>{this.phone=value;this.code='';this.identity.challengeId='';})
        Row({space:10}) {
          Checkbox({name:'identity-consent'}).select(this.consent).selectedColor(Paper.purple).onChange((value:boolean)=>{this.consent=value;})
          Text('我已阅读并同意上述手机号核验用途').fontSize(12).fontColor(Paper.ink).layoutWeight(1)
        }.width('100%')
        Button(this.identity.busy?'正在处理…':'获取短信验证码').width('100%').height(44).backgroundColor(Paper.field).fontColor(Paper.purple).enabled(!this.identity.busy && this.consent).onClick(()=>{this.identity.send(this.phone,this.consent);})
        TextInput({placeholder:'短信验证码',text:this.code}).type(InputType.Number).maxLength(8).height(48).onChange((value:string)=>{this.code=value;})
        Button('确认核验').width('100%').height(44).backgroundColor(Paper.purple).fontColor(Color.White).enabled(!this.identity.busy && !!this.identity.challengeId).onClick(()=>{this.identity.verify(this.code).then(()=>{if(this.identity.status.verified){this.phone='';this.code='';}});})
      }
      if(this.identity.error){Text(this.identity.error).fontSize(13).fontColor('#AA465B').width('100%')}
      if(this.identity.notice){Text(this.identity.notice).fontSize(13).fontColor(Paper.purple).width('100%')}
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}

@Component
export struct SafetyPanel {
  @ObjectLink vm: ChatStore;
  @ObjectLink safety: SafetyStore;
  onClose:()=>void=()=>{};
  @State private category: number = 0;
  @State private description: string = '';
  @State private messageId: string = '';
  @State private evidenceConsent: boolean = false;
  @State private appealText: string = '';
  aboutToAppear(): void {this.messageId=this.safety.evidenceMessageId;this.evidenceConsent=false;}
  private status(value: string): string {return value==='resolved'?'已处理':value==='dismissed'?'不予受理':value==='reviewing'?'处理中':value==='closed'?'已结案':value==='accepted'?'已受理':value==='rejected'?'未通过':'待处理';}
  private confirmBlock(id:string,blocked:boolean):void {
    AlertDialog.show({title:blocked?'拉黑这位用户？':'解除拉黑？',message:blocked?'拉黑后，双方的聊天、实时输入及邀请会被限制。已有正式聊天记录按现有保存规则保留。':'解除后仍需双方符合账号及好友权限才能继续聊天。',primaryButton:{value:'取消',action:()=>{}},secondaryButton:{value:blocked?'拉黑':'解除',action:()=>{this.safety.block(id,blocked);}}});
  }
  @Builder
  link(label:string,page:string){Button(label).width('100%').height(48).fontSize(14).fontColor(Paper.ink).backgroundColor(Paper.card).borderRadius(10).onClick(()=>{this.safety.page=page;if(page==='identity'){this.vm.identity.load().catch((error:Error)=>{this.vm.identity.error=error.message;});}})}
  @Builder
  home(){
    Text(this.safety.account.state==='active'?'账号状态正常':this.safety.account.state==='suspended'?'账号已暂停使用':'账号部分功能受限').fontSize(18).fontColor(Paper.ink).width('100%')
    if(this.safety.account.reason){Text(this.safety.account.reason).fontSize(13).fontColor(Paper.muted).lineHeight(23).width('100%')}
    this.link('身份核验','identity')
    this.link('拉黑名单','blocks')
    this.link('我的举报与反馈','reports')
    this.link('申诉与处理反馈','appeals')
    Text('投诉由运营者核查。请仅提交必要信息，不提供密码、验证码或完整身份证件。').fontSize(12).lineHeight(22).fontColor(Paper.muted).width('100%')
    Button('联系与使用帮助').fontColor(Paper.purple).backgroundColor(Color.Transparent).onClick(()=>{legal.document='support';})
  }
  @Builder
  reportForm(){
    Text('举报 '+this.safety.targetName).fontSize(19).fontColor(Paper.ink).width('100%')
    Select(this.safety.categories.map((item:ReportCategory):SelectOption=>{return {value:item.label};})).selected(this.category).value(this.safety.categories[this.category]?.label || '请选择原因').width('100%').onSelect((index:number)=>{this.category=index;})
    TextArea({placeholder:'请描述发生的情况、时间和必要线索',text:this.description}).maxLength(2000).height(150).onChange((value:string)=>{this.description=value;})
    if(this.safety.room){
      Text('临时房间仅提交你主动填写的说明，不提交房内正文或未发送草稿。房间结束后无法恢复内容。').fontSize(12).lineHeight(22).fontColor(Paper.muted).width('100%')
    } else if(this.safety.conversationId){
      TextInput({placeholder:'正式消息编号（选填）',text:this.messageId}).maxLength(128).height(44).onChange((value:string)=>{this.messageId=value;})
      Row({space:8}){Checkbox({name:'report-evidence'}).select(this.evidenceConsent).selectedColor(Paper.purple).onChange((value:boolean)=>{this.evidenceConsent=value;});Text('我同意将指定的已发送消息作为本次举报证据交运营者核查').fontSize(12).fontColor(Paper.muted).layoutWeight(1)}.width('100%')
    }
    Button('提交举报').width('100%').height(46).backgroundColor(Paper.purple).fontColor(Color.White).enabled(!this.safety.busy && !!this.description.trim()).onClick(()=>{this.safety.submitReport(this.safety.categories[this.category]?.id || 'other',this.description,this.messageId,this.evidenceConsent);})
    Button(this.safety.isBlocked(this.safety.targetId)?'解除拉黑':'同时拉黑这位用户').width('100%').height(44).backgroundColor(Paper.field).fontColor(Paper.purple).enabled(!this.safety.busy).onClick(()=>{this.confirmBlock(this.safety.targetId,!this.safety.isBlocked(this.safety.targetId));})
  }
  @Builder
  blocks(){
    if(!this.safety.blocks.length){Text('暂无拉黑用户').fontColor(Paper.muted).fontSize(14)}
    ForEach(this.safety.blocks,(item:BlockedUser)=>{Row({space:12}){Text(item.user.nickname).fontColor(Paper.ink).fontSize(15).layoutWeight(1);Button('解除拉黑').fontSize(13).fontColor(Paper.purple).backgroundColor(Paper.field).enabled(!this.safety.busy).onClick(()=>{this.confirmBlock(item.user.id,false);})}.width('100%').padding({top:12,bottom:12})},(item:BlockedUser)=>item.user.id)
  }
  @Builder
  reports(){
    if(!this.safety.reports.length){Text('暂无举报记录').fontColor(Paper.muted).fontSize(14)}
    ForEach(this.safety.reports,(item:SafetyReport)=>{Column({space:8}){Text(this.status(item.status)+' · '+item.id).fontSize(12).fontColor(Paper.purple).width('100%');Text(item.description).fontSize(14).fontColor(Paper.ink).width('100%');Text(item.resolution || '运营者尚未反馈处理结果').fontSize(13).fontColor(Paper.muted).lineHeight(22).width('100%')}.width('100%').padding(15).backgroundColor(Paper.card).borderRadius(12)},(item:SafetyReport)=>item.id)
  }
  @Builder
  appeals(){
    Text('如对账号限制或处理结果有异议，请说明相关编号和理由。').fontSize(13).lineHeight(23).fontColor(Paper.muted).width('100%')
    TextArea({placeholder:'填写申诉说明',text:this.appealText}).maxLength(2000).height(130).onChange((value:string)=>{this.appealText=value;})
    Button('提交申诉').width('100%').height(44).fontColor(Color.White).backgroundColor(Paper.purple).enabled(!this.safety.busy && !!this.appealText.trim()).onClick(()=>{this.safety.appeal(this.appealText);})
    ForEach(this.safety.appeals,(item:SafetyAppeal)=>{Column({space:8}){Text(this.status(item.status)+' · '+item.id).fontSize(12).fontColor(Paper.purple).width('100%');Text(item.description).fontSize(14).fontColor(Paper.ink).width('100%');Text(item.resolution || '等待运营者核查与反馈').fontSize(13).fontColor(Paper.muted).width('100%')}.width('100%').padding(15).backgroundColor(Paper.card).borderRadius(12)},(item:SafetyAppeal)=>item.id)
  }
  build(){
    Column(){
      Row(){Button('‹').width(44).height(48).fontSize(26).fontColor(Paper.purple).backgroundColor(Color.Transparent).accessibilityText('返回').onClick(()=>{if(this.safety.page!=='home'){this.safety.page='home';}else{this.onClose();}});Text('安全中心').fontSize(19).fontColor(Paper.ink).layoutWeight(1);Button('刷新').height(44).fontSize(13).fontColor(Paper.purple).backgroundColor(Color.Transparent).enabled(!this.safety.loading).onClick(()=>{this.safety.load();})}.width('100%')
      Scroll(){Column({space:15}){
        if(this.safety.page==='report'){this.reportForm()}
        else if(this.safety.page==='blocks'){this.blocks()}
        else if(this.safety.page==='reports'){this.reports()}
        else if(this.safety.page==='appeals'){this.appeals()}
        else if(this.safety.page==='identity'){IdentityPanel({vm:this.vm,identity:this.vm.identity})}
        else{this.home()}
        if(this.safety.loading){Text('正在读取安全记录…').fontSize(12).fontColor(Paper.muted)}
        if(this.safety.error){Text(this.safety.error).fontSize(13).fontColor('#AA465B').width('100%')}
        if(this.safety.notice){Text(this.safety.notice).fontSize(13).fontColor(Paper.purple).width('100%')}
      }.width('100%').padding({left:22,right:22,top:12,bottom:30}).alignItems(HorizontalAlign.Start)}.width('100%').layoutWeight(1).scrollBar(BarState.Off)
    }.width('100%').height('100%').backgroundColor(Paper.canvas)
  }
}

@Component
export struct AccountAccessPanel {
  @ObjectLink vm: ChatStore;
  @State private page: string = '';
  build(){
    Column(){
      if(this.page){
        Button('返回身份与安全').width('100%').height(44).fontColor(Paper.purple).backgroundColor(Color.Transparent).onClick(()=>{this.page='';})
        AccountSecurityPanel({vm:this.vm,page:this.page,onNavigate:(page:string)=>{this.page=page;}}).layoutWeight(1)
      } else {
        Scroll(){Column({space:15}){
          Text('继续使用 Typair').fontSize(24).fontColor(Paper.ink).width('100%')
          if(this.vm.safety.account.state!=='active'){Text(this.vm.safety.account.reason || '账号使用受到限制，可进入安全中心提交申诉。').fontSize(14).lineHeight(24).fontColor(Paper.ink).width('100%')}
          IdentityPanel({vm:this.vm,identity:this.vm.identity})
          if(this.vm.accessError){Text(this.vm.accessError).fontSize(13).fontColor('#AA465B').width('100%')}
          Button('重新检查并继续').width('100%').height(46).fontColor(Color.White).backgroundColor(Paper.purple).enabled(!this.vm.accessChecking).onClick(()=>{this.vm.prepareAccountAccess();})
          Button('安全中心与申诉').width('100%').height(44).fontColor(Paper.purple).backgroundColor(Paper.field).onClick(()=>{this.vm.safety.open();})
          Button('账号与安全 / 注销').width('100%').height(44).fontColor(Paper.purple).backgroundColor(Paper.field).onClick(()=>{this.page='account-security';})
          Button('退出登录').width('100%').height(44).fontColor(Paper.muted).backgroundColor(Color.Transparent).onClick(()=>{this.vm.logout();})
        }.width('100%').padding(24).alignItems(HorizontalAlign.Start)}.width('100%').layoutWeight(1)
      }
    }.width('100%').height('100%').backgroundColor(Paper.canvas)
  }
}
