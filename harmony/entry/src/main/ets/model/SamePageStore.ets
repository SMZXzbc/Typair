import { http } from '@kit.NetworkKit';
import { util } from '@kit.ArkTS';
import { ApiClient } from '../network/ApiClient';
import { User, EventData, Ok } from './Models';
import { PaperPoint, PaperBurst, validPaperPoint } from './PaperStars';

export interface SamePagePreferences { inviteAlerts: boolean; knocksEnabled: boolean; knockHaptics: boolean; }
export interface SamePageInvitation { id: string; conversationId: string; from: User; to: User; status: string; createdAt: number; expiresAt: number; }
export interface SamePageSnapshot { preferences: SamePagePreferences; incoming: SamePageInvitation[]; outgoing: SamePageInvitation[]; }
interface InvitationAnswer { conversationId: string; status: string; }
interface PreferencePatch { inviteAlerts?: boolean; knocksEnabled?: boolean; knockHaptics?: boolean; }

@Observed
export class SamePageStore {
  preferences: SamePagePreferences = { inviteAlerts: true, knocksEnabled: true, knockHaptics: true };
  incoming: SamePageInvitation[] = [];
  outgoing: SamePageInvitation[] = [];
  panel: boolean = false;
  busy: boolean = false;
  error: string = '';
  notice: string = '';
  knockSerial: number = 0;
  knockOwn: boolean = false;
  knockPoint: PaperPoint = { x: .5, y: .62 };
  knockRoom: string = '';
  knockBursts: PaperBurst[] = [];
  private burstTimers: number[] = [];
  knockReady: boolean = true;
  private api: ApiClient | null = null;
  private token: string = '';
  private epoch: number = 0;
  private requestEpoch: number = 0;
  private task: Promise<void> | null = null;
  private again: boolean = false;
  private expires: number = -1;
  private cooldown: number = -1;
  private knockBusy: boolean = false;
  private knockUntil: number = 0;
  private knockConversation: string = '';
  private seen: Set<string> = new Set();
  private resolved: Set<string> = new Set();
  private sendKeys: Map<string,string> = new Map();
  private noticeTimer: number = -1;
  private flashNotice(value: string): void { clearTimeout(this.noticeTimer); this.notice=value; this.noticeTimer=setTimeout(()=>{this.notice='';},3000); }

  bind(api: ApiClient, snapshot?: SamePageSnapshot): void {
    if (this.token === api.token && this.api === api) { return; }
    this.reset(); this.api = api; this.token = api.token;
    if (snapshot) { this.apply(snapshot); } else { this.refresh(); }
  }
  reset(): void {
    ++this.epoch; ++this.requestEpoch; this.task = null; this.again = false;
    clearTimeout(this.expires); clearTimeout(this.cooldown); clearTimeout(this.noticeTimer);
    this.api = null; this.token = ''; this.incoming = []; this.outgoing = [];
    this.panel = false; this.busy = false; this.error = ''; this.notice = '';
    this.knockSerial = 0; this.knockReady = true; this.knockBusy = false; this.knockUntil = 0; this.knockConversation = '';
    this.knockPoint = {x:.5,y:.62}; this.knockRoom = '';
    this.clearStars();
    this.preferences = { inviteAlerts: true, knocksEnabled: true, knockHaptics: true };
    this.seen.clear(); this.resolved.clear(); this.sendKeys.clear();
  }
  clearStars(): void {
    this.burstTimers.forEach((timer: number) => { clearTimeout(timer); });
    this.burstTimers = []; this.knockBursts = [];
  }
  private emitStars(id: string, own: boolean, point: PaperPoint): void {
    this.knockPoint = point; this.knockRoom = id; this.knockOwn = own;
    const serial = ++this.knockSerial;
    const burst: PaperBurst = {serial,room:id,own,point:{x:point.x,y:point.y},bornAt:Date.now()};
    this.knockBursts = this.knockBursts.concat([burst]).slice(-8);
    const timer = setTimeout(() => {
      this.knockBursts = this.knockBursts.filter((burst: PaperBurst) => burst.serial !== serial);
      this.burstTimers = this.burstTimers.filter((item: number) => item !== timer);
    },2400);
    this.burstTimers.push(timer);
  }
  private valid(epoch: number): boolean { return epoch === this.epoch && !!this.token && this.api?.token === this.token; }
  private apply(value: SamePageSnapshot): void {
    this.preferences = value.preferences;
    if(!this.preferences.knocksEnabled){this.clearStars();}
    this.incoming = value.incoming.filter((item: SamePageInvitation) => !this.resolved.has(item.id) && item.expiresAt > Date.now());
    this.outgoing = value.outgoing.filter((item: SamePageInvitation) => item.expiresAt > Date.now());
    clearTimeout(this.expires);
    const times = this.incoming.concat(this.outgoing).map((item: SamePageInvitation) => item.expiresAt);
    if (times.length) {
      this.expires = setTimeout(() => {
        this.incoming = this.incoming.filter((item: SamePageInvitation) => item.expiresAt > Date.now());
        this.outgoing = this.outgoing.filter((item: SamePageInvitation) => item.expiresAt > Date.now());
        this.refresh();
      }, Math.max(10, Math.min(...times) - Date.now() + 20));
    }
  }
  async refresh(): Promise<void> {
    if (!this.api || !this.token || this.api.token !== this.token) { return; }
    if (this.task) { this.again = true; return this.task; }
    const epoch = this.epoch;
    const task = this.refreshLoop(epoch); this.task = task;
    try { await task; } finally { if (this.task === task) { this.task = null; } }
  }
  private async refreshLoop(epoch: number): Promise<void> {
    do {
      this.again = false;
      const request = ++this.requestEpoch;
      try { const value = await this.api!.request<SamePageSnapshot>('/same-page'); if (this.valid(epoch) && request === this.requestEpoch) { this.apply(value); } }
      catch (_) { /* Optional interaction refresh never blocks text input. */ }
    } while (this.again && this.valid(epoch));
  }
  async invite(id: string): Promise<void> {
    if (!this.api || this.busy) { return; }
    this.busy = true; this.error = ''; this.notice = ''; const epoch = this.epoch;
    let key = this.sendKeys.get(id);
    if (!key) { key = util.generateRandomUUID(); this.sendKeys.set(id,key); }
    try {
      const value = await this.api.request<SamePageInvitation>(`/conversations/${id}/same-page-invites`, http.RequestMethod.POST, JSON.stringify({clientKey:key}));
      if (this.valid(epoch)) { this.sendKeys.delete(id); this.flashNotice(value.status === 'expired' ? '上次邀请已到期，可以重新邀请' : '邀请已送达，等对方来坐一会儿'); await this.refresh(); }
    } catch (error) { if (this.valid(epoch)) { this.error = (error as Error).message || '邀请未确认，请重试'; } }
    finally { if (this.valid(epoch)) { this.busy = false; } }
  }
  async answer(id: string, accept: boolean): Promise<string> {
    if (!this.api || this.busy) { return ''; }
    this.busy = true; this.error = ''; const epoch = this.epoch;
    try {
      const value = await this.api.request<InvitationAnswer>(`/same-page/invitations/${id}/${accept?'accept':'ignore'}`,http.RequestMethod.POST,'{}');
      if (!this.valid(epoch)) { return ''; }
      this.resolved.add(id); if (this.resolved.size > 128) { this.resolved.delete(Array.from(this.resolved)[0]); } ++this.requestEpoch;
      this.incoming = this.incoming.filter((item: SamePageInvitation) => item.id !== id);
      this.panel = false; this.refresh(); return accept ? value.conversationId : '';
    } catch (error) { if (this.valid(epoch)) { this.error = (error as Error).message || '邀请暂时无法处理'; this.refresh(); } return ''; }
    finally { if (this.valid(epoch)) { this.busy = false; } }
  }
  async preference(key: string, enabled: boolean): Promise<void> {
    if (!this.api || this.busy) { return; }
    const body: PreferencePatch = {};
    if (key === 'inviteAlerts') { body.inviteAlerts = enabled; }
    else if (key === 'knocksEnabled') { body.knocksEnabled = enabled; }
    else if (key === 'knockHaptics') { body.knockHaptics = enabled; }
    else { return; }
    const epoch = this.epoch; this.busy = true; this.error = ''; ++this.requestEpoch;
    try {
      const value = await this.api.request<SamePagePreferences>('/same-page/preferences',http.RequestMethod.POST,JSON.stringify(body));
      if (this.valid(epoch)) { this.preferences = value; if(!value.knocksEnabled){this.clearStars();} this.refresh(); }
    } catch (error) { if (this.valid(epoch)) { this.error = (error as Error).message || '设置未保存，请重试'; } }
    finally { if (this.valid(epoch)) { this.busy = false; } }
  }
  receive(data: EventData, conversationId: string, allowed: boolean): void {
    if (!allowed || !this.preferences.knocksEnabled || data.conversationId !== conversationId || !data.eventId || this.seen.has(data.eventId)) { return; }
    // This live SSE event is never stored/replayed. Device wall clocks need not
    // match the server; local burst lifetime handles delayed layout instead.
    if (data.point && !validPaperPoint(data.point) || data.createdAt && !Number.isFinite(Date.parse(data.createdAt))) { return; }
    this.seen.add(data.eventId); if (this.seen.size > 64) { const first = Array.from(this.seen)[0]; this.seen.delete(first); }
    this.emitStars(conversationId,false,data.point || {x:.5,y:.62});
  }
  async knock(id: string, allowed: boolean, point: PaperPoint = {x:.5,y:.62}): Promise<void> {
    if (!allowed || !this.api || !this.preferences.knocksEnabled || this.knockBusy || (id === this.knockConversation && Date.now() < this.knockUntil)) { return; }
    if (!validPaperPoint(point)) { return; }
    const epoch = this.epoch;
    this.knockConversation = id; this.knockUntil = Date.now() + 4000;
    this.knockBusy = true; this.knockReady = false; this.emitStars(id,true,point);
    clearTimeout(this.cooldown); this.cooldown = setTimeout(() => { this.knockReady = !this.knockBusy; },4000);
    try { await this.api.request<Ok>(`/conversations/${id}/paper-knock`,http.RequestMethod.POST,JSON.stringify({clientId:this.api.clientId,clientKey:util.generateRandomUUID(),point}),'knock'); }
    catch (error) { if (this.valid(epoch)) { this.flashNotice((error as Error).message || '星光未送达'); } }
    finally { if (this.valid(epoch)) { this.knockBusy = false; if (Date.now() >= this.knockUntil) { this.knockReady = true; } } }
  }
}
