import { ChatStore } from './ChatStore';
import { User } from './Models';

export interface SafetyAccount { state: string; reason: string; }
export interface ReportCategory { id: string; label: string; }
interface SafetyStatus { account: SafetyAccount; reportCategories: ReportCategory[]; }
export interface BlockedUser { user: User; createdAt: string; }
export interface SafetyReport { id: string; category: string; description: string; status: string; resolution: string; createdAt: string; updatedAt: string; }
export interface SafetyAppeal { id: string; description: string; status: string; resolution: string; createdAt: string; updatedAt: string; }
interface BlockList { blocks: BlockedUser[]; }
interface ReportList { reports: SafetyReport[]; }
interface AppealList { appeals: SafetyAppeal[]; }
interface ReportResult { report: SafetyReport; }
interface ReportBody { targetUserId: string; category: string; description: string; conversationId?: string; messageId?: string; evidenceConsent?: boolean; }

@Observed
export class SafetyStore {
  panel: boolean = false;
  page: string = 'home';
  account: SafetyAccount = {state:'active',reason:''};
  categories: ReportCategory[] = [{id:'harassment',label:'骚扰'},{id:'fraud',label:'欺诈'},{id:'illegal',label:'违法违规'},{id:'privacy',label:'隐私侵权'},{id:'other',label:'其他'}];
  blocks: BlockedUser[] = [];
  reports: SafetyReport[] = [];
  appeals: SafetyAppeal[] = [];
  targetId: string = '';
  targetName: string = '';
  conversationId: string = '';
  room: boolean = false;
  evidenceMessageId: string = '';
  busy: boolean = false;
  loading: boolean = false;
  error: string = '';
  notice: string = '';
  private epoch: number = 0;
  private request: number = 0;
  private chat: ChatStore;
  constructor(chat: ChatStore){this.chat=chat;}
  reset(): void {++this.epoch;++this.request;this.panel=false;this.page='home';this.account={state:'active',reason:''};this.blocks=[];this.reports=[];this.appeals=[];this.targetId='';this.targetName='';this.conversationId='';this.busy=false;this.loading=false;this.error='';this.notice='';}
  async loadStatus(): Promise<SafetyStatus> {
    const epoch=this.epoch,session=this.chat.sessionRevision();
    const result=await this.chat.profileRequest<SafetyStatus>('/safety/status');
    if(epoch===this.epoch && session===this.chat.sessionRevision() && this.chat.user){this.account=result.account;this.categories=result.reportCategories;}
    return result;
  }
  open(page: string = 'home'): void {this.panel=true;this.page=page;this.error='';this.notice='';this.load();}
  report(user: User | null, conversationId: string = '', room: boolean = false, messageId: string = ''): void {
    if(!user || user.id===this.chat.user?.id){this.open();return;}
    this.targetId=user.id;this.targetName=user.nickname;this.conversationId=conversationId;this.room=room;this.evidenceMessageId=room?'':messageId;this.open('report');
  }
  async load(): Promise<void> {
    const request=++this.request,epoch=this.epoch,session=this.chat.sessionRevision();if(!this.chat.user){return;}
    this.loading=true;this.error='';
    try {
      await this.loadStatus();
      const blocks=await this.chat.profileRequest<BlockList>('/safety/blocks');
      const reports=await this.chat.profileRequest<ReportList>('/safety/reports');
      const appeals=await this.chat.profileRequest<AppealList>('/safety/appeals');
      if(epoch===this.epoch && request===this.request && session===this.chat.sessionRevision()){this.blocks=blocks.blocks;this.reports=reports.reports;this.appeals=appeals.appeals;}
    } catch(error){if(epoch===this.epoch && request===this.request && session===this.chat.sessionRevision()){this.error=(error as Error).message || '暂时无法读取安全记录';}}
    finally{if(epoch===this.epoch && request===this.request && session===this.chat.sessionRevision()){this.loading=false;}}
  }
  isBlocked(id: string): boolean {return this.blocks.some((item:BlockedUser)=>item.user.id===id);}
  async block(id: string, blocked: boolean): Promise<void> {
    if(this.busy || !this.chat.user){return;}const epoch=this.epoch,session=this.chat.sessionRevision();this.busy=true;this.error='';
    try {
      await this.chat.socialRequest<BlockList>('/safety/blocks',JSON.stringify({userId:id,blocked:blocked}));
      if(epoch!==this.epoch || session!==this.chat.sessionRevision()){return;}
      if(blocked && this.chat.current?.peer?.id===id){this.chat.leaveConversation();}
      this.notice=blocked?'已拉黑，可在拉黑名单中解除':'已解除拉黑';await this.load();
      if(this.chat.accessReady){await this.chat.refresh();}
    } catch(error){if(epoch===this.epoch && session===this.chat.sessionRevision()){this.error=(error as Error).message || '操作未完成';}}
    finally{if(epoch===this.epoch && session===this.chat.sessionRevision()){this.busy=false;}}
  }
  async submitReport(category: string, description: string, messageId: string, consent: boolean): Promise<void> {
    if(this.busy || !this.chat.user){return;}
    if(!this.targetId || !description.trim()){this.error='请填写举报对象和具体情况';return;}
    if(!this.room && messageId.trim() && !consent){this.error='附上正式消息前请主动授权提交该条消息证据';return;}
    const body: ReportBody={targetUserId:this.targetId,category:category,description:description.trim()};
    if(this.conversationId){body.conversationId=this.conversationId;}
    if(!this.room && messageId.trim() && consent){body.messageId=messageId.trim();body.evidenceConsent=true;}
    const epoch=this.epoch,session=this.chat.sessionRevision();this.busy=true;this.error='';
    try {
      const result=await this.chat.socialRequest<ReportResult>('/safety/reports',JSON.stringify(body));
      if(epoch!==this.epoch || session!==this.chat.sessionRevision()){return;}
      this.notice='举报已提交，编号 '+result.report.id;this.page='reports';await this.load();
    } catch(error){if(epoch===this.epoch && session===this.chat.sessionRevision()){this.error=(error as Error).message || '举报未提交，请重试';}}
    finally{if(epoch===this.epoch && session===this.chat.sessionRevision()){this.busy=false;}}
  }
  async appeal(description: string): Promise<void> {
    if(this.busy || !this.chat.user){return;}if(!description.trim()){this.error='请填写申诉说明';return;}
    const epoch=this.epoch,session=this.chat.sessionRevision();this.busy=true;this.error='';
    try {
      await this.chat.socialRequest<AppealList>('/safety/appeals',JSON.stringify({description:description.trim()}));
      if(epoch!==this.epoch || session!==this.chat.sessionRevision()){return;}this.notice='申诉已提交，可在此查看处理反馈';await this.load();
    } catch(error){if(epoch===this.epoch && session===this.chat.sessionRevision()){this.error=(error as Error).message || '申诉未提交，请重试';}}
    finally{if(epoch===this.epoch && session===this.chat.sessionRevision()){this.busy=false;}}
  }
}
