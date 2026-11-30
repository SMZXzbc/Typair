import {TextMark,TextSelection,textSelection,rebaseMarks,toggleMark,normalizeMarks} from './TextMarks';
import { OutgoingSentence } from './Models';
import { HuaweiAuthorizer, HuaweiChallenge, HuaweiProof, HuaweiChallengeBody } from './HuaweiAccount';
import { SamePageStore } from './SamePageStore';
import { SentenceGame, SentenceChallengeResult, SentenceChallengeAction, SentenceWork, SentenceWorksResult } from './SentenceChallenge';
import { BlockStore } from './BlockStore';
import { SocialProfile, ProfilePatch } from './SocialModels';
import { ServiceEndpoint } from '../network/ServiceEndpoint';
import {StickerMoment,momentsTouch,flightDuration} from './StickerPlay';
import {StickerInteractionResult,EventData} from './Models';
import {DraftPump,WritingStyle,writingStyle} from './WritingCore';
import { HistoryViewport, ChatLocation } from './Models';
import { chatSwipeAction } from './ChatNavigation';
import { http } from '@kit.NetworkKit';
import { util } from '@kit.ArkTS';
import { preferences } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';
import { accessibility } from '@kit.AccessibilityKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { ownSticker } from './ChatCatalog';
import { ApiClient, ApiFailure } from '../network/ApiClient';
import { CloudPush, CloudPushAccount } from './CloudPush';
import { SessionVault, sessionToken, MessageNotifier, FriendNoticeGate, FriendNotice } from './Continuity';
import { User, Conversation, Message, FriendRequest, Requests, Bootstrap, AuthResult, ConversationDetail,
  HistoryResult, ServerEvent, LoginBody, ProfileBody, UserIdBody, JoinBody, PresenceBody, DraftBody, SendBody, Presence, Ok, DraftState, ReferenceLocator,
  Health, ChatMedia, ChatPreferences, ChatExpression, ExpressionResult, ChatCodeword, CodewordResult, ChatSearchResult, Envelope, StickerPlacement, ConversationListChange } from './Models';

interface HistoryRefreshBody { ids: string[]; }
interface SentenceDraft {
  id: string;
  revision: number;
  text: string;
  gap: number;
}
@Observed
export class ChatStore {
  blocks: BlockStore = new BlockStore(this);
  samePage: SamePageStore = new SamePageStore();
  challengeGame: SentenceGame | null = null;
  challengeText: string = '';
  challengeGap: number = 0;
  private suspendedChallengeDraft: SentenceDraft | null = null;
  challengeTotal: number = 1;
  challengeCompleted: number = 0;
  challengeWorkCount: number = 0;
  challengeWorks: SentenceWork[] = [];
  challengeWorksLoading: boolean = false;
  challengeWorksError: string = '';
  private challengeWorksSerial: number = 0;
  challengeOpen: boolean = false;
  peerChallengeVisit: string = '';
  peerChallengeUnread: boolean = false;
  private seenPeerChallengeVisit: string = '';
  challengeChatOpen: boolean = false;
  challengeChatUnread: number = 0;
  challengeChatLatest: Message | null = null;
  private challengeChatSequence: number = 0;
  challengeReady: boolean = false;
  challengeBusy: boolean = false;
  challengeError: string = '';
  challengeSeen: boolean = false;
  private challengeId: string = '';
  private challengeSerial: number = 0;
  private challengeEpoch: number = 0;
  context: common.UIAbilityContext | null = null;
  sessionVault: SessionVault | null = null;
  huaweiAuthorizer: HuaweiAuthorizer | null = null;
  notifier: MessageNotifier | null = null;
  sessionState: string = 'signed-out';
  sessionError: string = '';
  notificationsEnabled: boolean = false;
  paperStarsSeen: boolean = false;
  markPaperStarsSeen(): void { this.paperStarsSeen=true; try{this.pref?.putSync('paperStarsSeen',true);this.pref?.flush().catch(()=>{});}catch(_){} }
  cloudPush: CloudPush | null = null;
  pushStatus: string = '开启后接收好友消息提醒';
  private pushDeviceId: string = '';
  private pushSyncEpoch: number = 0;
  snapshotReady: boolean = false;
  private noticeGate: FriendNoticeGate = new FriendNoticeGate();
  private notificationEpoch: number = 0;
  private pendingNotice: FriendNotice | null = null;
  baseURL: string = ServiceEndpoint.origin;
  productionEndpoint: boolean = ServiceEndpoint.production;
  user: User | null = null;
  friends: User[] = [];
  incoming: FriendRequest[] = [];
  outgoing: FriendRequest[] = [];
  conversations: Conversation[] = [];
  searchResults: User[] = [];
  userSearchFinished: boolean = false;
  current: Conversation | null = null;
  messages: Message[] = [];
  hasMore: boolean = false;
  hasNewer: boolean = false;
  historyTargetId: string = '';
  historyQuery: string = '';
  historyFromSearch: boolean = false;
  historyPosition: number = 0;
  tab: string = '消息';
  page: string = 'home';
  connected: boolean = false;
  bothPresent: boolean = false;
  peerText: string = '';
  peerTextMarks:TextMark[]=[];
  peerSelection:TextSelection|null=null;
  ownTextMarks:TextMark[]=[];
  ownSelection:TextSelection={start:0,end:0,direction:'forward',focused:false};
  markUndoAvailable:boolean=false;
  peerTyping: boolean = false;
  peerWriting: boolean = false;
  ownWriting: boolean = false;
  peerLiveStyle: WritingStyle | null = null;
  private peerWritingTimer: number = -1;
  private ownWritingTimer: number = -1;
  ownText: string = '';
  ownSent: boolean = false;
  outgoingPreview: OutgoingSentence | null = null;
  queuedCount: number = 0;
  editingSentence: boolean = false;
  private sentenceQueues: Map<string, OutgoingSentence[]> = new Map();
  private parkedDrafts: Map<string, DraftState> = new Map();
  private peerDraftClientId: string = '';
  private peerDraftRevision: number = -1;
  ownStatus: string = '准备说点什么';
  sending: boolean = false;
  composing: boolean = false;
  busy: boolean = false;
  error: string = '';
  notice: string = '';
  starSide: string = '';
  reducedMotion: boolean = false;
  version: number = 0;
  referenceLabel: string = '';
  shareDraft: boolean = true;
  peerSharing: boolean = true;
  chatPreferences: ChatPreferences = { writerFont:'hand',writerInk:'purple',readerFont:'original',layout: 'paper', favoriteEmoji: [], recentEmoji: [], favoriteStickers: [], recentStickers: [], stickerPack: 'jelly' };
  expressions: ChatExpression[] = [];
  codewords: ChatCodeword[] = [];
  chatSearch: Message[] = [];
  chatSearchQuery: string = '';
  chatPanel: string = '';
  stickerDraft: string = '';
  attachmentDrafts: ChatMedia[] = [];
  replyDraft: Message | null = null;
  latestOwn: Message | null = null;
  latestPeer: Message | null = null;
  contextMessages: Message[] = [];
  revealSticker: string = '';
  revealSide: string = '';
  stickerMoments:StickerMoment[]=[];
  private momentTimers:Map<string,number>=new Map();
  private placementRooms:Map<string,string>=new Map();
  revealSource: string = '';
  revealSerial: number = 0;
  revealCount: number = 0;
  revealPoint: StickerPlacement | null = null;
  revealFromOwn: boolean = false;
  private localPlacedEffects: Set<string> = new Set();
  placingSticker: boolean = false;
  placementError: string = '';
  private placedSends: Map<string, SendBody> = new Map();
  private placedBusy: Map<string, string> = new Map();
  private placedErrors: Map<string, string> = new Map();
  private revealEvents: Set<string> = new Set();
  liveFeedback: string = '';
  effect: string = '';
  chatMediaEpoch: number = 0;
  onChatBack: () => boolean = () => false;
  onChatCleanup: () => void = () => {};
  onChatSuspend: () => void = () => {};
  onChatSwipeAllowed: (x: number, y: number) => boolean = () => true;
  async swipeConversation(direction: string): Promise<void> {
    if (!this.current || !['live','history'].includes(this.page) || this.composing) { return; }
    if (this.page === 'live' && this.onChatBack()) { return; }
    const target=chatSwipeAction(this.page,direction);
    if(target === 'history') {this.onChatSuspend();await this.showHistory();}
    else if(target === 'live') {this.returnLive();}
    else if(target === 'leave') {this.leaveConversation();}
  }
  private chatSearchEpoch: number = 0;
  private chatExtrasEpoch: number = 0;
  private chatPreferencesEpoch: number = 0;
  private preferenceQueue: Promise<void> = Promise.resolve();
  private feedbackTimer: number = -1;
  onSocialChanged: () => void = () => {};
  onProfileUpdated: () => void = () => {};
  onCalendarChanged: () => void = () => {};
  onSocialSession: () => void = () => {};
  private api: ApiClient = new ApiClient();
  private foreground: boolean = true;
  private drafts: Map<string, DraftState> = new Map();
  private lastMessages: Map<string, Message[]> = new Map();
  private peerRevisions: Map<string, number> = new Map();
  private animatedIds: Set<string> = new Set();
  private draftPublisher: DraftPump = new DraftPump(async () => {const id=this.current?.id;if(id) {await this.publishDraft(id);}});
  private heartbeat: number = -1;
  private starTimer: number = -1;
  private presenceRevision: number = Date.now();
  private viewEpoch: number = 0;
  private originPage: string = 'home';
  onPageChange: (page: string) => void = () => {};
  private activeActions: number = 0;
  private refreshTask: Promise<void> | null = null;
  private refreshAgain: boolean = false;
  navigate(page: string): void { if (this.page !== page) { if (page !== 'live') { this.resetChallenge(); } this.samePage.clearStars(); this.page = page; this.onPageChange(page); } }
  cancelNavigation(): void { ++this.viewEpoch; this.api.cancelScope('view'); }
  showProfilePage(): void {
    if(this.current?.type==='room'){this.onRoomExitRequested();return;}
    if (this.current) { this.leaveConversation(); }
    this.cancelNavigation(); this.navigate('social');
  }
  cancelMediaReads(scope: string): void { this.api.cancelScope(scope); }
  async profileMedia(path: string): Promise<ArrayBuffer> { return this.api.binary(path, null, 'image/jpeg', 'profile-media'); }
  cancelProfileReads(): void { this.api.cancelScope('profile'); }
  async profileRequest<T>(path: string): Promise<T> { return this.api.request<T>(path, http.RequestMethod.GET, '', 'profile'); }
  updateProfileUser(user: User): void { if (user.id === this.user?.id) { this.user = user; this.pauseStatusNotifications(); if (!this.motionAllowed()) { this.clearFeedback(); } } }
  presenceMode(): string { return this.user?.presenceMode || 'online'; }
  private pauseStatusNotifications(force: boolean = false): void {
    if (!force && this.presenceMode() === 'online') { return; }
    ++this.notificationEpoch; this.notificationsEnabled = false; this.notifier?.clear();
    this.syncCloudPush();
    if (this.pref) { this.pref.putSync('messageNotifications', false); this.pref.flush().catch(() => {}); }
  }
  async setPresenceMode(mode: string): Promise<void> {
    if (!this.user || !['online', 'invisible', 'dnd'].includes(mode)) { return; }
    const auth = this.authEpoch, change = ++this.presenceChange;
    ++this.accountPresenceEpoch;
    // Pause immediately, including any pending system notification permission request.
    if (mode !== 'online') { ++this.notificationEpoch; this.notificationsEnabled = false; this.notifier?.clear(); this.syncCloudPush(); }
    const body: ProfilePatch = { presenceMode: mode };
    try {
      const profile = await this.api.request<SocialProfile>('/social/profile', http.RequestMethod.POST, JSON.stringify(body));
      if (auth !== this.authEpoch || change !== this.presenceChange || !this.user) { return; }
      ++this.accountPresenceEpoch; this.updateProfileUser(profile.user);
      this.notice = '状态已更新'; await this.refresh();
    } catch (error) { if (auth === this.authEpoch && change === this.presenceChange) { await this.refresh().catch(() => {}); } throw new Error((error as Error).message || '状态更新失败'); }
  }

  private authEpoch: number = 0;
  private bootstrapEpoch: number = 0;
  private accountPresenceEpoch: number = 0;
  private presenceChange: number = 0;
  private listMutationEpoch: number = 0;
  private listActionBusy: Set<string> = new Set();
  private listActionKeys: Map<string, string> = new Map();
  private clearedSequences: Map<string, number> = new Map();
  private clearVersions: Map<string, number> = new Map();
  private userSearchEpoch: number = 0;
  private messageEpoch: number = 0;
  private detailEpoch: number = 0;
  private contextEpoch: number = 0;
  private historyEpoch: number = 0;
  private historyMutationCounter: number = 0;
  private historyRevisions: Map<string, number> = new Map();
  private historyViewports: Map<string, HistoryViewport> = new Map();
  rememberHistoryViewport(id: string, viewport: HistoryViewport): void { if (!id) { return; } this.historyViewports.set(id, viewport); if (this.historyViewports.size > 8) { this.historyViewports.delete(this.historyViewports.keys().next().value as string); } }
  historyViewport(): HistoryViewport | null { return this.historyViewports.get(this.current?.id || '') || null; }
  private socialEpoch: number = 0;
  private messageMutations: Map<string, number> = new Map();
  private pendingSends: Set<string> = new Set();
  private endedRooms: Set<string> = new Set();
  roomShield: boolean = false;
  onRoomExitRequested: () => void = () => {};
  onRoomPrivacy: (enabled: boolean) => void = (_enabled: boolean) => {};
  private roomTimer: number = -1;
  private roomVerification: number = 0;
  private roomEnds: Set<string> = new Set();
  private watchRooms(): void {
    if(this.roomTimer>=0) {clearTimeout(this.roomTimer);this.roomTimer=-1;}
    const values=this.conversations.filter((c:Conversation)=>c.type==='room'&&!this.endedRooms.has(c.id));
    if(this.current?.type==='room'&&!values.some((c:Conversation)=>c.id===this.current?.id)){values.push(this.current);}
    let deadline=Number.POSITIVE_INFINITY;
    values.forEach((c:Conversation)=>{deadline=Math.min(deadline,c.expiresAt||0);});
    if(!Number.isFinite(deadline)){return;}
    this.roomTimer=setTimeout(()=>{values.forEach((c:Conversation)=>{if((c.expiresAt||0)<=Date.now()){this.purgeRoom(c.id,'本次房间已到期，本机内容已清除');}});this.watchRooms();},Math.max(0,deadline-Date.now()));
  }
  private purgeRoom(id:string, notice:string=''):void {
    this.endedRooms.add(id);++this.listMutationEpoch;
    this.conversations=this.conversations.filter((c:Conversation)=>c.id!==id);
    this.sentenceQueues.delete(id);this.parkedDrafts.delete(id);this.api.cancelScope('sentence:'+id);
    this.drafts.delete(id);this.lastMessages.delete(id);this.historyViewports.delete(id);this.historyRevisions.delete(id);
    Array.from(this.placementRooms.keys()).forEach((key:string)=>{if(this.placementRooms.get(key)===id){this.placedSends.delete(key);this.placedBusy.delete(key);this.placedErrors.delete(key);this.placementRooms.delete(key);}});this.renderPlacementState();
    this.pendingSends.forEach((key:string)=>{if(key.startsWith(id+':'))this.pendingSends.delete(key);});
    this.messageMutations.forEach((_value:number,key:string)=>{if(key.startsWith(id+':'))this.messageMutations.delete(key);});
    if(this.current?.id===id){++this.roomVerification;this.leaveConversation(true);this.roomShield=false;this.onRoomPrivacy(false);if(notice)this.notice=notice;}
  }
  async verifyRoom():Promise<void> {
    const id=this.current?.id;if(!id||this.current?.type!=='room'){return;}
    this.roomShield=true;
    if((this.current.expiresAt||0)<=Date.now()){this.purgeRoom(id,'本次房间已到期，本机内容已清除');return;}
    const verification=++this.roomVerification,epoch=this.authEpoch;
    try{await this.loadDetail(id,this.viewEpoch);
      if(verification!==this.roomVerification||epoch!==this.authEpoch||this.current?.id!==id||!this.foreground){return;}
      await this.reportPresence();
      if(verification===this.roomVerification&&this.current?.id===id){this.roomShield=false;this.watchRooms();}
    }catch(error){if(verification===this.roomVerification&&this.current?.id===id){if(error instanceof ApiFailure && [401,404,410].includes(error.status)){this.purgeRoom(id,'本次房间已结束，本机内容已清除');}else{this.notice='暂时无法确认房间状态，内容保持遮蔽';}}}
  }
  private async flushRoomEnds():Promise<void> {
    const epoch=this.authEpoch;
    for(const id of this.roomEnds){try{await this.api.request<Ok>(`/conversations/${id}/end`,http.RequestMethod.POST,'{}','room');if(epoch!==this.authEpoch)return;this.roomEnds.delete(id);this.notice='本次房间已结束';}
      catch(error){if(epoch!==this.authEpoch)return;if(error instanceof ApiFailure && [401,410].includes(error.status)){this.roomEnds.delete(id);}else{this.notice='本机内容已清除；尚未收到服务端结束确认，房间将按有效期结束';}}}
  }
  async answerRoomRequest(requestId:string,accepted:boolean):Promise<void>{const id=this.current?.id;if(!id)return;await this.api.request<Conversation>(`/conversations/${id}/admission`,http.RequestMethod.POST,JSON.stringify({requestId:requestId,accepted:accepted}));if(this.current?.id===id)await this.refresh();}

  private pref: preferences.Preferences | null = null;
  private reduceListener: (value: boolean) => void = (value: boolean) => { this.reducedMotion = value; if (value) { this.clearFeedback(); } };

  async initialize(restore: boolean = true): Promise<void> {
    // Read this synchronously before the first preferences await so the very
    // first visible launch frame already respects the system motion setting.
    if (deviceInfo.sdkApiVersion >= 23) {
      try {
        this.reducedMotion = accessibility.isAnimationReduceEnabledSync();
        accessibility.onAnimationReduceStateChange(this.reduceListener);
      } catch (_) { this.reducedMotion = false; }
    } else { this.reducedMotion = false; }
    if (this.context) {
      try {
        this.pref = await preferences.getPreferences(this.context, { name: 'chat_ing_settings' });
        this.baseURL = ServiceEndpoint.production ? ServiceEndpoint.origin : await this.pref.get('baseURL', this.baseURL) as string;
      } catch (_) { this.notice = '设备设置暂不可用，本次仍可连接默认服务'; }
    }
    this.api.baseURL = this.baseURL;
    this.notificationsEnabled = this.pref ? this.pref.getSync('messageNotifications', false) as boolean : false;
    this.paperStarsSeen = this.pref ? this.pref.getSync('paperStarsSeen', false) as boolean : false;
    this.challengeSeen = this.pref ? this.pref.getSync('sentenceChallengeSeen', false) as boolean : false;
    this.api.onUnauthorized = () => {
      if (this.user && this.sessionState !== 'checking') {
        this.logout(false).then(() => { if (!this.user) { this.notice = '登录已过期，请重新登录'; } });
      }
    };
    this.api.onEvent = (event: ServerEvent) => { this.handleEvent(event); };
    this.api.onConnection = (connected: boolean) => {
      this.connected = connected;
      if (!connected) { this.setPeerChallengeVisit(''); this.samePage.clearStars(); this.bothPresent = false; this.clearPeerDraft(); this.clearFeedback(); }
      else { this.samePage.refresh(); this.restoreConnection(); this.refreshChallenge(); }
    };
    this.heartbeat = setInterval(() => {
      if (this.user && this.foreground && this.connected) { this.reportPresence(); }
    }, 12000);
    if (restore) { await this.restoreSession(); }
  }

  async restoreSession(): Promise<void> {
    if (this.user || this.sessionState === 'checking' || !this.sessionVault) { return; }
    const epoch = ++this.authEpoch;
    this.sessionState = 'checking'; this.sessionError = '';
    try {
      const allowed = this.pref ? this.pref.getSync('restoreSession', true) as boolean : true;
      const token = allowed ? sessionToken(this.sessionVault.read(), this.baseURL) : '';
      if (!token) { this.sessionState = 'signed-out'; this.cloudPush?.update(null).catch(() => {}); return; }
      this.api.token = token;
      const user = await this.api.request<User>('/me');
      if (epoch !== this.authEpoch) { return; }
      this.user = user; this.pauseStatusNotifications(); this.sessionState = 'ready'; this.onSocialSession(); this.navigate('home');
      await this.startSession();
    } catch (error) {
      if (epoch !== this.authEpoch) { return; }
      this.api.token = '';
      if (error instanceof ApiFailure && error.status === 401) {
        await this.logout(false); this.notice = '登录已过期，请重新登录';
      } else {
        this.sessionState = 'offline';
        this.sessionError = (error as Error).message?.includes('安全登录') ? (error as Error).message : '暂时没有连上服务，登录信息已保留。';
      }
    }
  }

  private async rememberSession(): Promise<void> {
    if (!this.sessionVault || !this.user) { return; }
    const epoch = this.authEpoch;
    try {
      this.sessionVault.write({ origin: this.baseURL, token: this.api.token });
      if (this.pref) { this.pref.putSync('restoreSession', true); await this.pref.flush(); }
    } catch (_) { if (epoch === this.authEpoch) { this.notice = '已登录；安全存储暂不可用，下次打开可能需要重新登录'; } }
  }

  async setNotifications(enabled: boolean): Promise<void> {
    const epoch = this.authEpoch;
    if (!this.user || !this.notifier || enabled && this.presenceMode() !== 'online') { return; }
    const change = ++this.notificationEpoch;
    this.notificationsEnabled = enabled;
    let permitted = false;
    if (enabled) { try { permitted = await this.notifier.enable(); } catch (_) { permitted = false; } }
    if (epoch !== this.authEpoch || change !== this.notificationEpoch || !this.user || this.presenceMode() !== 'online') { return; }
    this.notificationsEnabled = enabled && permitted;
    if (!this.notificationsEnabled) { this.notifier.clear(); }
    await this.syncCloudPush();
    if (epoch !== this.authEpoch || change !== this.notificationEpoch || !this.user) { return; }
    if (this.pref) { this.pref.putSync('messageNotifications', this.notificationsEnabled); await this.pref.flush(); }
    this.notice = enabled && !permitted ? '通知未开启，可在系统设置中允许 Typair 通知' : this.notificationsEnabled ? this.cloudPush ? this.pushStatus : '已开启好友消息提醒' : '已关闭好友消息提醒';
  }

  async syncCloudPush(): Promise<void> {
    if (!this.cloudPush || !this.user) { return; }
    const revision = ++this.pushSyncEpoch, epoch = this.authEpoch;
    if (!this.pushDeviceId) {
      this.pushDeviceId = this.pref ? this.pref.getSync('pushDeviceId', '') as string : '';
      if (!/^[A-Za-z0-9_-]{16,128}$/.test(this.pushDeviceId)) {
        this.pushDeviceId = util.generateRandomUUID();
        if (this.pref) { this.pref.putSync('pushDeviceId', this.pushDeviceId); this.pref.flush().catch(() => {}); }
      }
    }
    let enabled = this.notificationsEnabled && this.presenceMode() === 'online';
    if (enabled) { this.pushStatus = '离线提醒正在连接'; }
    if (enabled && this.notifier) { try { enabled = await this.notifier.isEnabled(); } catch (_) { enabled = false; } }
    if (epoch !== this.authEpoch || revision !== this.pushSyncEpoch || !this.user) { return; }
    if (this.notificationsEnabled && !enabled && this.presenceMode() === 'online') {
      this.notificationsEnabled = false;
      if (this.pref) { this.pref.putSync('messageNotifications', false); this.pref.flush().catch(() => {}); }
    }
    const account: CloudPushAccount = { origin: this.baseURL, token: this.api.token, userId: this.user.id, deviceId: this.pushDeviceId, enabled: enabled };
    const status = await this.cloudPush.update(account);
    if (epoch === this.authEpoch && revision === this.pushSyncEpoch && status) { this.pushStatus = status; }
  }

  async receiveCloudNotice(conversationId: string, userId: string, messageId: string): Promise<void> {
    if (!this.user || this.user.id !== userId || !this.foreground || !this.notificationsEnabled || this.presenceMode() !== 'online') { return; }
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(conversationId) || !/^[A-Za-z0-9_-]{1,128}$/.test(messageId)) { return; }
    const epoch = this.authEpoch;
    try {
      const detail = await this.api.request<ConversationDetail>(`/conversations/${conversationId}`);
      if (epoch !== this.authEpoch || this.user?.id !== userId || detail.conversation.type !== 'friend') { return; }
      const result = await this.api.request<HistoryResult>(`/conversations/${conversationId}/messages?around=${messageId}&limit=1`);
      if (epoch !== this.authEpoch || this.user?.id !== userId) { return; }
      const message = result.messages.find((item: Message): boolean => item.id === messageId);
      if (message) { this.notifyFriend(message); }
      this.refresh().catch(() => {});
    } catch (_) {}
  }

  queueNotice(conversationId: string, userId: string): void {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(conversationId) || !/^[A-Za-z0-9_-]{1,128}$/.test(userId)) { return; }
    this.pendingNotice = { conversationId: conversationId, userId: userId, messageId: '' };
    if (this.user) { this.openPendingNotice(); }
  }
  private async openPendingNotice(): Promise<void> {
    const notice = this.pendingNotice;
    if (!notice || !this.user || !this.foreground) { return; }
    this.pendingNotice = null;
    if (notice.userId !== this.user.id || this.current?.type === 'room') { return; }
    const epoch = this.authEpoch;
    const nav = this.viewEpoch;
    try {
      const detail = await this.api.request<ConversationDetail>(`/conversations/${notice.conversationId}`);
      if (epoch === this.authEpoch && nav === this.viewEpoch && this.user?.id === notice.userId && detail.conversation.type === 'friend' && this.foreground && this.current?.type !== 'room') {
        await this.openConversation(detail.conversation);
      }
    } catch (_) { if (epoch === this.authEpoch) { this.notice = '这段聊天暂时无法打开，请在消息列表重试'; } }
  }

  private async notifyFriend(message: Message): Promise<void> {
    if (!this.user || this.presenceMode() !== 'online' || !this.notificationsEnabled || !this.foreground || message.senderId === this.user.id || message.conversationId.startsWith('room-')) { return; }
    const epoch = this.authEpoch;
    let conversation = this.conversations.find((item: Conversation) => item.id === message.conversationId) || null;
    if (!conversation) {
      try { conversation = (await this.api.request<ConversationDetail>(`/conversations/${message.conversationId}`)).conversation; }
      catch (_) { return; }
    }
    if (epoch !== this.authEpoch || !this.user || this.presenceMode() !== 'online') { return; }
    const notice = this.noticeGate.take(message, conversation, this.user?.id || '', this.notificationsEnabled,
      this.foreground, this.page, this.current?.id || '');
    if (notice && this.notifier) { this.notifier.publish(notice).catch(() => {}); }
  }

  async saveServer(url: string): Promise<void> {
    const clean = url.trim().replace(/\/+$/, '');
    if (ServiceEndpoint.production && clean !== ServiceEndpoint.origin) { throw new Error('正式版本使用已配置的 HTTPS 服务，无需更换地址'); }
    if (!/^https?:\/\/[^\s/]+(?::\d+)?$/.test(clean)) { throw new Error('请输入完整服务地址，例如 http://10.21.168.31:4317'); }
    if (this.user || this.sessionState !== 'signed-out') { await this.logout(); }
    const previous = this.api.baseURL;
    this.api.baseURL = clean;
    try { await this.api.request<Ok>('/health'); }
    catch (err) { this.api.baseURL = previous; throw new Error('无法连接服务，请检查电脑服务、同一网络和服务地址'); }
    this.baseURL = clean;
    if (this.pref) { await this.pref.put('baseURL', clean); await this.pref.flush(); }
    this.notice = '服务器地址已保存，连接成功';
  }

  async reconnectService(): Promise<void> {
    const epoch = this.authEpoch;
    await this.api.request<Ok>('/health');
    if (epoch !== this.authEpoch || !this.user || !this.foreground) { return; }
    await this.startSession();
  }

  async authenticate(username: string, password: string, nickname: string, register: boolean,
    onAccepted: (animations: boolean) => Promise<void> = async (_animations: boolean): Promise<void> => {}): Promise<void> {
    const body: LoginBody = { username: username.trim(), password: password, nickname: nickname.trim() };
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(body.username)) { throw new Error('账号需为 3–32 位字母、数字、下划线、点或短横线'); }
    if (password.length < 8 || password.length > 128) { throw new Error('密码需为 8–128 位'); }
    const epoch = ++this.authEpoch;
    const auth = await this.api.request<AuthResult>(register ? '/auth/register' : '/auth/login', http.RequestMethod.POST, JSON.stringify(body)).catch((error: Error) => {
      if (epoch === this.authEpoch) { this.error = error.message || '登录失败，请重试'; }
      throw error;
    });
    await this.finishAuthentication(auth, epoch, onAccepted);
  }

  async acquireHuaweiProof(purpose: string, password: string = '', active: () => boolean = (): boolean => true): Promise<HuaweiProof | null> {
    if (!this.huaweiAuthorizer) { throw new Error('请在 HarmonyOS 手机版中使用华为授权'); }
    const epoch = this.authEpoch;
    const body: HuaweiChallengeBody = { purpose: purpose, currentPassword: password };
    const challenge = await this.api.request<HuaweiChallenge>('/auth/huawei/challenge', http.RequestMethod.POST, JSON.stringify(body));
    if (epoch !== this.authEpoch || !active()) { return null; }
    const idToken = await this.huaweiAuthorizer.authorize(challenge);
    if (epoch !== this.authEpoch || !active()) { return null; }
    return { challengeId: challenge.id, idToken: idToken };
  }

  async authenticateWithHuawei(onAccepted: (animations: boolean) => Promise<void>, active: () => boolean = (): boolean => true): Promise<void> {
    if (this.user) { return; }
    const epoch = ++this.authEpoch;
    try {
      const proof = await this.acquireHuaweiProof('login', '', active);
      if (!proof || epoch !== this.authEpoch || !active()) { return; }
      const auth = await this.api.request<AuthResult>('/auth/huawei/login', http.RequestMethod.POST, JSON.stringify(proof));
      if (epoch !== this.authEpoch || !active()) { return; }
      await this.finishAuthentication(auth, epoch, onAccepted);
    } catch (error) {
      if (epoch === this.authEpoch && active()) { this.error = (error as Error).message || '华为登录未完成，请重试'; }
    }
  }

  private async finishAuthentication(auth: AuthResult, epoch: number, onAccepted: (animations: boolean) => Promise<void>): Promise<void> {
    if (epoch !== this.authEpoch) { return; }
    await onAccepted(!this.reducedMotion && this.foreground);
    if (epoch !== this.authEpoch) { return; }
    this.clearedSequences.clear(); this.clearVersions.clear(); this.listActionBusy.clear(); this.listActionKeys.clear(); ++this.listMutationEpoch;
    this.api.token = auth.token;
    this.user = auth.user;
    this.blocks.reset();
    this.pauseStatusNotifications();
    this.sessionState = 'ready'; this.snapshotReady = false;
    this.onSocialSession();
    this.error = '';
    this.notice = '';
    this.navigate('home');
    await this.rememberSession();
    if (epoch !== this.authEpoch || !this.user) { return; }
    await this.startSession();
  }

  private async startSession(): Promise<void> {
    const epoch = this.authEpoch;
    await this.refresh().catch(() => {});
    if (epoch !== this.authEpoch || !this.user) { return; }
    this.loadChatPreferences().catch(() => {});
    this.api.connect();
    this.openPendingNotice();
    this.syncCloudPush();
  }

  onBlocksChanged(peerId: string, blocked: boolean): void {
    const current = this.current;
    if (blocked && current?.peer?.id === peerId) {
      if (current.type === 'room') {
        this.purgeRoom(current.id, '本次房间已结束，本机内容已清除');
      } else {
        this.leaveConversation();
        this.drafts.delete(current.id);
        this.sentenceQueues.delete(current.id);
        this.parkedDrafts.delete(current.id);
        this.api.cancelScope('sentence:' + current.id);
      }
    }
    if (this.blocks.panel) { this.blocks.load(); }
    this.refresh().catch(() => {});
  }

  async refresh(): Promise<void> {
    if (!this.user) { return; }
    this.refreshAgain = true; if (this.refreshTask) { return this.refreshTask; }
    const task = this.refreshLoop(); this.refreshTask = task;
    try { await task; } finally { if (this.refreshTask === task) { this.refreshTask = null; } }
  }
  private async refreshLoop(): Promise<void> { while (this.refreshAgain && this.user) { this.refreshAgain = false; await this.refreshSnapshot(); } }
  private async refreshSnapshot(): Promise<void> {
    const epoch = this.authEpoch;
    const requestEpoch = ++this.bootstrapEpoch;
    const listEpoch = this.listMutationEpoch;
    const presenceEpoch = this.accountPresenceEpoch;
    const state = await this.api.request<Bootstrap>('/bootstrap');
    if (epoch !== this.authEpoch || requestEpoch !== this.bootstrapEpoch || !this.user) { return; }
    if (listEpoch !== this.listMutationEpoch) { this.refreshAgain = true; return; }
    if (presenceEpoch !== this.accountPresenceEpoch) { this.refreshAgain = true; return; }
    this.updateProfileUser(state.user);
    this.samePage.bind(this.api, state.samePage);
    this.snapshotReady = true;
    if (!this.motionAllowed()) { this.clearFeedback(); }
    this.friends = state.friends;
    this.incoming = state.requests.incoming;
    this.outgoing = state.requests.outgoing;
    state.conversationStates?.forEach((change: ConversationListChange) => {
      const changed = (change.clearVersion || 0) > (this.clearVersions.get(change.conversationId) || 0) || change.clearBeforeSequence > (this.clearedSequences.get(change.conversationId) || 0);
      this.applyHistoryCutoff(change.conversationId, change.clearBeforeSequence, change.clearVersion || 0);
      if (changed && change.hidden && this.current?.id === change.conversationId) { this.leaveConversation(); }
    });
    state.conversations.forEach((conversation: Conversation) => { this.applyHistoryCutoff(conversation.id, conversation.clearBeforeSequence || 0, conversation.clearVersion || 0); });
    this.conversations = state.conversations.filter((conversation:Conversation)=>!this.endedRooms.has(conversation.id)).map((conversation: Conversation) => this.preserveEnded(conversation));
    this.conversations.filter((item: Conversation) => item.type === 'friend' && !item.unreadCount).forEach((item: Conversation) => { this.notifier?.cancelConversation(item.id); });
    if (this.current) {
      const currentId = this.current.id;
      const latest = this.conversations.find((item: Conversation) => item.id === currentId);
      if (latest) {
        const admitted = this.current.admission === 'pending' && latest.admission === 'member';
        const peerJoined = !this.current.peer && !!latest.peer;
        this.current = latest;
        if (admitted) {
          this.reportPresence();
          this.loadDetail(latest.id, this.viewEpoch).catch(() => {});
        }
        if ((admitted || peerJoined) && latest.id !== this.challengeId) { this.refreshChallenge(); }
      }
      else if(this.current.type==='room'){this.purgeRoom(currentId,'本次房间已结束，本机内容已清除');}

    }
    this.watchRooms();
  }

  clearUserSearch(): void {
    ++this.userSearchEpoch;
    this.searchResults = [];
    this.userSearchFinished = false;
  }
  async findUsers(input: string): Promise<void> {
    this.clearUserSearch();
    const query = input.trim();
    if (!query) { return; }
    const epoch = this.authEpoch, sequence = this.userSearchEpoch;
    const current = (): boolean => epoch === this.authEpoch && sequence === this.userSearchEpoch && !!this.user;
    try {
      const users = await this.api.request<User[]>(`/users?query=${encodeURIComponent(query)}`);
      if (!current()) { return; }
      const user = users.find((candidate: User) => candidate.username.toLowerCase() === query.toLowerCase());
      this.searchResults = user ? [user] : [];
      this.userSearchFinished = true;
    } catch (error) {
      if (current()) { throw new Error((error as Error).message || '搜索失败，请重试'); }
    }
  }
  async conversationAction(id: string, action: string): Promise<void> {
    const operation = id + ':' + action, epoch = this.authEpoch;
    if (this.listActionBusy.has(operation)) { return; }
    this.listActionBusy.add(operation); ++this.listMutationEpoch;
    let key = this.listActionKeys.get(operation);
    if (!key) { key = util.generateRandomUUID(); this.listActionKeys.set(operation, key); }
    try {
      const result = await this.api.request<ConversationListChange>(`/conversations/${id}/list-action`, http.RequestMethod.POST, JSON.stringify({ action: action, clientKey: key }));
      if (epoch !== this.authEpoch || !this.user) { return; }
      ++this.listMutationEpoch; this.applyHistoryCutoff(id, result.clearBeforeSequence, result.clearVersion || 0);
      if (action === 'read' || action === 'delete') { this.notifier?.cancelConversation(id); }
      if (result.hidden) { this.conversations = this.conversations.filter((item: Conversation) => item.id !== id); }
      this.listActionKeys.delete(operation);
      await this.refresh();
    } finally { if (epoch === this.authEpoch) { this.listActionBusy.delete(operation); } }
  }
  private applyHistoryCutoff(id: string, sequence: number, version: number = 0): void {
    if (sequence <= (this.clearedSequences.get(id) || 0) && version <= (this.clearVersions.get(id) || 0)) { return; }
    this.clearedSequences.set(id, Math.max(sequence, this.clearedSequences.get(id) || 0)); this.clearVersions.set(id, Math.max(version, this.clearVersions.get(id) || 0));
    this.lastMessages.delete(id); this.drafts.delete(id); this.historyViewports.delete(id);
    if (this.current?.id === id) {
      this.api.cancelScope('view'); ++this.detailEpoch; ++this.historyEpoch; ++this.contextEpoch; ++this.chatSearchEpoch;
      this.messages = this.messages.filter((message: Message) => (message.sequence || 0) > sequence);
      this.contextMessages = []; this.chatSearch = []; this.latestOwn = null; this.latestPeer = null;
      this.clearChallengeChatAlert();
      this.onChatSuspend(); this.onChatCleanup(); this.renderOwn(); this.clearPeerDraft(); ++this.chatMediaEpoch;
    }
  }
  async requestFriend(id: string): Promise<void> {
    const body: UserIdBody = { userId: id };
    await this.api.request<FriendRequest>('/friends/requests', http.RequestMethod.POST, JSON.stringify(body));
    await this.refresh(); this.notice = '好友申请已发送';
  }
  async answerRequest(id: string, accept: boolean): Promise<void> {
    await this.api.request<Ok>(`/friends/requests/${id}/${accept ? 'accept' : 'reject'}`, http.RequestMethod.POST, '{}');
    await this.refresh();
  }
  async openFriend(id: string): Promise<void> {
    const epoch = this.authEpoch; const nav = this.viewEpoch;
    const body: UserIdBody = { userId: id };
    const conversation = await this.api.request<Conversation>('/conversations/friend', http.RequestMethod.POST, JSON.stringify(body));
    if (epoch !== this.authEpoch || nav !== this.viewEpoch || !this.user) { return; }
    await this.openConversation(conversation);
  }
  async createRoom(alias:string=''): Promise<void> {
    if(this.current?.type==='room'){this.onRoomExitRequested();return;}
    const epoch = this.authEpoch; const nav = this.viewEpoch;
    const health=await this.api.request<Health>('/health');if(health.capabilities?.privateRooms!==1)throw new Error('当前服务尚不支持退出后清除的房间，请重启本地服务后重试');if(epoch!==this.authEpoch||nav!==this.viewEpoch)return;
    const room = await this.api.request<Conversation>('/rooms', http.RequestMethod.POST, JSON.stringify({privacyVersion:1,alias:alias}));
    if(epoch!==this.authEpoch||nav!==this.viewEpoch||!this.user){if(epoch===this.authEpoch)this.api.request<Ok>(`/conversations/${room.id}/end`,http.RequestMethod.POST,'{}','room').catch(()=>{});return;}
    await this.refresh(); if (epoch !== this.authEpoch || nav !== this.viewEpoch || !this.user) { return; } await this.openConversation(room);
  }
  async joinRoom(code: string, alias:string=''): Promise<void> {
    const epoch = this.authEpoch; const nav = this.viewEpoch;
    const health=await this.api.request<Health>('/health');if(health.capabilities?.privateRooms!==1)throw new Error('当前服务尚不支持退出后清除的房间，请重启本地服务后重试');if(epoch!==this.authEpoch||nav!==this.viewEpoch)return;const mutation=this.listMutationEpoch;
    const body: JoinBody = { privacyVersion:1,inviteCode: code.trim(), alias:alias };
    const room = await this.api.request<Conversation>('/rooms/join', http.RequestMethod.POST, JSON.stringify(body));
    if(this.endedRooms.has(room.id)){if(mutation!==this.listMutationEpoch)return;this.endedRooms.delete(room.id);}
    if(epoch!==this.authEpoch||nav!==this.viewEpoch||!this.user){if(epoch===this.authEpoch)this.api.request<Ok>(`/conversations/${room.id}/end`,http.RequestMethod.POST,'{}','room').catch(()=>{});return;}
    await this.refresh(); if (epoch !== this.authEpoch || nav !== this.viewEpoch || !this.user) { return; } await this.openConversation(room);
  }

  async openConversation(conversation: Conversation): Promise<void> {
    if(this.endedRooms.has(conversation.id)){this.notice='本次房间已失效';return;}
    if(this.current?.type==='room'&&this.current.id!==conversation.id){this.onRoomExitRequested();return;}
    this.notifier?.cancelConversation(conversation.id);
    if (this.page !== 'live' && this.page !== 'history') { this.originPage = this.page; }
    this.api.cancelScope('view');
    this.flushDraftTimer();
    this.clearFeedback();
    this.clearHistoryTarget();
    if (this.current?.id !== conversation.id) { this.resetChallenge(); }
    this.current = conversation;this.roomShield=false;this.onRoomPrivacy(conversation.type==='room');this.watchRooms();
    this.chatPanel = ''; this.chatSearch = []; this.chatSearchQuery = ''; this.shareDraft = this.draft(conversation.id).shareDraft; this.peerSharing = true; this.contextMessages = [];
    ++this.chatMediaEpoch;
    this.navigate(conversation.status === 'ended' ? 'history' : 'live');
    const epoch = ++this.viewEpoch;
    this.messages = []; this.bothPresent = false; this.peerText = ''; this.peerTyping = false;
    this.error = ''; this.starSide = '';
    this.renderOwn();
    this.reportPresence();
    await this.loadDetail(conversation.id, epoch);
    if (epoch !== this.viewEpoch || this.current?.id !== conversation.id) { return; }
    if(conversation.type!=='room')this.markRead(conversation.id);
    if (this.page === 'history' && !this.messages.length) { await this.loadHistory(); }
  }

  private async loadDetail(id: string, epoch: number): Promise<void> {
    const detailEpoch = ++this.detailEpoch;
    const requestEpoch = this.messageEpoch;
    const socialEpoch = this.socialEpoch;
    const presenceEpoch = this.accountPresenceEpoch;
    const detail = await this.api.request<ConversationDetail>(`/conversations/${id}`, http.RequestMethod.GET, '', 'view');
    if (this.endedRooms.has(id) || this.current?.id !== id || epoch !== this.viewEpoch || socialEpoch !== this.socialEpoch || detailEpoch !== this.detailEpoch) { return; }
    if (presenceEpoch !== this.accountPresenceEpoch) { detail.conversation.peerOnline = null; if (detail.conversation.peer) { detail.conversation.peer.presence = null; } this.refresh().catch(() => {}); }
    this.applyHistoryCutoff(id, detail.conversation.clearBeforeSequence || 0, detail.conversation.clearVersion || 0);
    this.current = this.preserveEnded(detail.conversation);this.watchRooms();
    this.shareDraft = this.draft(id).shareDraft;
    const previous = this.lastMessages.get(id) || [];
    const merged = detail.lastMessages.map((message: Message) => {
      const recent = previous.find((saved: Message) => saved.senderId === message.senderId);
      return recent && (this.messageMutations.get(`${id}:${message.senderId}`) || 0) > requestEpoch ? recent : message;
    });
    previous.forEach((message: Message) => { if (!merged.some((item: Message) => item.senderId === message.senderId)) { merged.push(message); } });
    this.lastMessages.set(id, merged);
    const own = this.draft(id);
    if (!own.initialized) {
      own.initialized = true;
      const saved = merged.find((message: Message) => message.senderId === this.user?.id);
      own.text = ''; own.sent = false;
    }
    this.renderOwn();
    if (this.chatPreferences.layout === 'context') { this.loadChatContext().catch(() => {}); }
    if (!this.peerTyping) { this.clearPeerDraft(); }
    if (this.current.status === 'ended') {
      this.navigate('history'); this.bothPresent = false; this.reportPresence();
      if (!this.messages.length) { await this.loadHistory(); }
    } else if (id !== this.challengeId) {
      this.refreshChallenge();
    }
  }

  async showHistory(): Promise<void> {
    this.flushDraftTimer();
    this.clearFeedback();
    this.clearHistoryTarget();
    this.navigate('history'); this.bothPresent = false; this.clearPeerDraft();
    this.onChatSuspend(); this.reportPresence(); const viewport = this.historyViewport();
    await this.loadHistory(false, false, viewport?.id || '', !!viewport);
  }
  returnLive(): void {
    if (this.historyFromSearch) { this.leaveConversation(); this.navigate('social'); return; }
    ++this.historyEpoch;
    if (this.current?.status === 'ended') { this.leaveConversation(); return; }
    this.navigate('live'); this.reportPresence();
  }
  leaveConversation(force:boolean=false): void {
    if(!force&&this.current?.type==='room'){this.onRoomExitRequested();return;}
    this.roomShield=false;this.onRoomPrivacy(false);
    this.historyRevisions.clear(); this.api.cancelScope('view');
    this.onChatSuspend(); this.onChatCleanup();
    this.flushDraftTimer(); ++this.viewEpoch;
    this.clearFeedback();
    ++this.historyEpoch; this.clearHistoryTarget();
    this.navigate(this.originPage); this.originPage = 'home'; this.current = null; this.messages = []; this.bothPresent = false;
    this.clearPeerDraft();this.peerText = ''; this.peerTyping = false; this.ownText = ''; this.starSide = '';
    this.referenceLabel = '';this.ownTextMarks=[];this.peerTextMarks=[];this.ownSelection={start:0,end:0,direction:'forward',focused:false};this.peerSelection={start:0,end:0,direction:'forward',focused:false};this.markUndoAvailable=false;
    this.chatPanel = ''; this.chatSearch = []; this.expressions = []; this.codewords = []; this.latestOwn = null; this.latestPeer = null; this.contextMessages = [];
    this.attachmentDrafts = []; this.stickerDraft = ''; this.replyDraft = null; this.shareDraft = true; ++this.chatMediaEpoch; ++this.chatSearchEpoch;
    this.reportPresence();
  }
  private clearHistoryTarget(): void {
    this.historyTargetId = ''; this.historyQuery = ''; this.historyFromSearch = false; this.hasNewer = false; this.hasMore = false;
  }
  async openMessageHistory(conversationId: string, messageId: string, query: string = ''): Promise<void> {
    this.flushDraftTimer();
    const epoch = ++this.viewEpoch; const auth = this.authEpoch; const social = this.socialEpoch;
    this.current = null; this.navigate('history'); this.messages = []; this.clearHistoryTarget();
    this.historyFromSearch = true; this.historyTargetId = messageId; this.historyQuery = query;
    this.bothPresent = false; this.peerText = ''; this.peerTyping = false; this.error = ''; this.reportPresence();
    const detail = await this.api.request<ConversationDetail>(`/conversations/${encodeURIComponent(conversationId)}`);
    if (epoch !== this.viewEpoch || auth !== this.authEpoch || !this.user || this.page !== 'history') { return; }
    this.current = this.preserveEnded(detail.conversation);
    this.lastMessages.set(conversationId, social === this.socialEpoch ? detail.lastMessages : detail.lastMessages.map((message: Message): Message => this.maskReference(message)));
    this.shareDraft = this.draft(conversationId).shareDraft;
    await this.loadHistory(false, false, messageId);
  }
  private mergeHistory(messages: Message[]): Message[] {
    const seen = new Set<string>();
    return messages.filter((message: Message) => { if (seen.has(message.id)) { return false; } seen.add(message.id); return true; })
      .sort((a: Message, b: Message) => (a.sequence || 0) - (b.sequence || 0) || a.createdAt.localeCompare(b.createdAt));
  }
  async locateHistoryDay(day: string): Promise<void> {
    if(this.page!=='history' || !this.current) {return;}
    await this.loadHistory(false,false,'',false,day);
  }
  async loadHistory(older: boolean = false, newer: boolean = false, around: string = '', restore: boolean = false, day: string = ''): Promise<void> {
    const id = this.current?.id;
    if (!id) { return; }
    const epoch = this.viewEpoch;
    const mutation = this.historyMutationCounter;
    const sequence = ++this.historyEpoch;
    const previousIds = new Set<string>(this.messages.map((message: Message) => message.id));
    const cursor = around ? `&around=${encodeURIComponent(around)}` : older && this.messages.length ? `&before=${encodeURIComponent(this.messages[0].id)}` : newer && this.messages.length ? `&after=${encodeURIComponent(this.messages[this.messages.length - 1].id)}` : '';
    const history = await this.api.request<HistoryResult>(`/conversations/${id}/messages?limit=60${day ? '&day='+encodeURIComponent(day) : cursor}`, http.RequestMethod.GET, '', 'view');
    if (id !== this.current?.id || epoch !== this.viewEpoch || sequence !== this.historyEpoch || this.page !== 'history') { return; }
    if (around && (history.targetMessageId !== around || !history.messages.some((message: Message) => message.id === around))) { throw new Error('当前服务尚不支持消息定位，请重启本地服务后重试。'); }
    const arrived = (around || day) && history.hasNewer ? [] : older || newer ? this.messages : this.messages.filter((message: Message) => !previousIds.has(message.id));
    const incoming = history.messages.map((message: Message) => (this.historyRevisions.get(message.id) || 0) > mutation ? this.messages.find((current: Message) => current.id === message.id) || message : message);
    this.messages = this.mergeHistory(incoming.concat(arrived));
    if (!newer) { this.hasMore = history.hasMore; }
    if (!older) { this.hasNewer = !!history.hasNewer; }
    if ((around || day) && !restore) { this.historyTargetId = history.targetMessageId || around; }
    if(day) {this.historyQuery='';}
    if (around || day || !previousIds.size) { ++this.historyPosition; }
  }

  private async refreshHistoryMessages(target: string = ''): Promise<void> {
    const id = this.current?.id; if (!id || this.page !== 'history') { return; }
    const ids = target ? this.messages.filter((message: Message) => message.id === target).map((message: Message) => message.id) : this.messages.map((message: Message) => message.id);
    if (!ids.length) { return; }
    const auth = this.authEpoch, view = this.viewEpoch, social = this.socialEpoch, revision = ++this.historyMutationCounter;
    ids.forEach((messageId: string) => { this.historyRevisions.set(messageId, revision); });
    const updates: Message[] = [];
    for (let offset = 0; offset < ids.length; offset += 200) {
      const body: HistoryRefreshBody = { ids: ids.slice(offset, offset + 200) };
      const rows = await this.api.request<Message[]>('/conversations/' + encodeURIComponent(id) + '/messages/refresh', http.RequestMethod.POST, JSON.stringify(body), 'view');
      if (auth !== this.authEpoch || view !== this.viewEpoch || social !== this.socialEpoch || this.current?.id !== id || this.page !== 'history') { return; }
      updates.push(...rows);
    }
    const replacements: Map<string, Message> = new Map(); updates.forEach((message: Message) => { if (this.historyRevisions.get(message.id) === revision) { replacements.set(message.id, message); } });
    this.messages = this.messages.map((message: Message) => replacements.get(message.id) || message);
  }
  changeText(text: string, composing: boolean = false): void {
    const id = this.current?.id;
    if (!id || this.current?.status !== 'active' || this.sending) { return; }
    const state = this.draft(id);
    if (state.awaitingInput && text === state.text && !composing) { return; }
    if (state.sent) { state.textMarks=[];state.markUndo=[];state.selection={start:0,end:0,direction:'forward',focused:false};state.reference = null; state.referenceLabel = ''; state.stickerId = ''; state.media = []; state.reply = null; }
    if(composing&&!state.composing){state.compositionBase={text:state.text,marks:state.textMarks.slice()};}
    const base=state.compositionBase;state.textMarks=rebaseMarks(base?base.text:state.text,text,base?base.marks:state.textMarks);
    if(state.text!==text){state.markUndo=[];}if(!composing){state.compositionBase=null;}
    state.initialized = true; state.awaitingInput = false;
    state.composing = composing;
    state.text = text; state.sent = false; state.status = text ? '正在输入' : '准备说点什么';
    if (state.pendingText !== text) { state.pendingId = ''; state.pendingText = ''; }
    this.renderOwn();
    clearTimeout(this.ownWritingTimer);this.ownWriting=!!text;this.ownWritingTimer=setTimeout(() => {this.ownWriting=false;},1400);
    if (composing) { return; }
    this.draftPublisher.request();
  }

  changeSelection(start:number,end:number,focused:boolean,direction:string='forward'):void {
    if(!this.current||this.sending){return;}const state=this.draft(this.current.id);if(state.sent||state.composing){return;}
    const selection=textSelection(state.text,{start,end,focused,direction});if(JSON.stringify(state.selection)===JSON.stringify(selection)){return;}state.selection=selection;this.ownSelection=selection;this.draftPublisher.request();
  }
  markText(kind:string,color:string='yellow'):void {
    if(!this.current||this.sending||this.composing){return;}const state=this.draft(this.current.id),s=state.selection;if(state.sent||s.start===s.end){this.notice='请先长按选中要标记的文字';return;}
    if(state.textMarks.length>=128&&kind!=='clear'){this.notice='记号较多，请先清除一些';return;}
    state.markUndo=state.markUndo.slice(-19);state.markUndo.push({text:state.text,marks:state.textMarks.slice()});
    state.textMarks=toggleMark(state.text,state.textMarks,s.start,s.end,kind,color);
    if(kind==='strike'&&state.textMarks.some((m:TextMark)=>m.kind==='strike'&&m.start<=s.start&&m.end>=s.end)){state.selection={start:s.end,end:s.end,direction:'forward',focused:s.focused};}
    state.pendingId='';state.pendingFingerprint='';this.renderOwn();this.draftPublisher.request(true);
  }
  undoTextMark():void {if(!this.current||this.sending||this.composing){return;}const state=this.draft(this.current.id);if(state.sent){return;}const undo=state.markUndo.pop();if(!undo||undo.text!==state.text){return;}state.textMarks=undo.marks;state.pendingId='';state.pendingFingerprint='';this.renderOwn();this.draftPublisher.request(true);}

  async sendLocation(point: ChatLocation, clientMessageId: string): Promise<void> {
    const epoch = this.authEpoch, id = this.current?.id;
    if (!id || !this.user || !this.foreground || this.page !== 'live' || this.current?.status !== 'active') { return; }
    const body: SendBody = { text: '', location: point, clientMessageId: clientMessageId };
    const message = await this.api.request<Message>(`/conversations/${id}/messages`, http.RequestMethod.POST, JSON.stringify(body));
    if (epoch === this.authEpoch && this.user) { this.applyMessage(message, true); }
  }

  async send(): Promise<void> {
    const conversation = this.current;
    if (!conversation || !this.user || conversation.status !== 'active') { return; }
    const draft = this.draft(conversation.id);
    if ((!draft.text.trim() && !draft.stickerId && !draft.media.length) || draft.composing || draft.previewing || draft.uploading > 0) { return; }
    const queue = this.sentenceQueues.get(conversation.id) || [];
    if (queue.length >= 8 && !draft.editingId) { this.notice = '待发送内容较多，请先处理上一句'; return; }
    this.flushDraftTimer();
    const body: SendBody = { text: draft.text, textMarks: normalizeMarks(draft.text,draft.textMarks), clientMessageId: util.generateRandomUUID(), clientId: this.api.clientId, draftRevision: ++draft.revision };
    if (draft.reference) { body.reference = draft.reference; }
    if (draft.stickerId) { body.stickerId = draft.stickerId; }
    if (draft.media.length) { body.mediaIds = draft.media.map((media: ChatMedia) => media.id); }
    if (draft.reply) { body.replyToMessageId = draft.reply.id; }
    const item: OutgoingSentence = { id: body.clientMessageId, conversationId: conversation.id, body: body, state: 'queued', error: '', text: draft.text,
      label: draft.text || (draft.stickerId ? '[贴纸]' : draft.media[0]?.kind === 'voice' ? '[语音]' : '[图片]'), media: draft.media.slice(), reply: draft.reply, reference: draft.reference };
    const replacement = queue.findIndex((entry: OutgoingSentence) => entry.id === draft.editingId);
    if (replacement >= 0) { queue.splice(replacement,1,item); } else { queue.push(item); }
    this.sentenceQueues.set(conversation.id,queue);
    const next = this.parkedDrafts.get(conversation.id) || new DraftState();
    this.parkedDrafts.delete(conversation.id);
    next.revision = Math.max(next.revision,draft.revision); next.shareDraft = draft.shareDraft; next.initialized = true; next.sent = false; next.awaitingInput = !next.text && !next.media.length && !next.stickerId;
    next.selection = textSelection(next.text,{start:next.text.length,end:next.text.length,direction:'forward',focused:draft.selection.focused});
    this.drafts.set(conversation.id,next);
    this.ownWriting = false; this.error = ''; this.renderOwn(); this.draftPublisher.request(true);
    await this.pumpSentences(conversation.id);
  }

  private async pumpSentences(id: string): Promise<void> {
    const item = this.sentenceQueues.get(id)?.[0];
    if (!item || item.state !== 'queued' || !this.user || this.endedRooms.has(id)) { return; }
    const epoch = this.authEpoch, social = this.socialEpoch;
    item.state = 'sending'; if (this.current?.id === id) { this.renderOwn(); }
    try {
      const message = await this.api.request<Message>(`/conversations/${id}/messages`,http.RequestMethod.POST,JSON.stringify(item.body),'sentence:'+id);
      if (epoch !== this.authEpoch || !this.user || this.endedRooms.has(id)) { return; }
      this.applyMessage(social === this.socialEpoch ? message : this.maskReference(message),true);
    } catch (error) {
      if (epoch !== this.authEpoch || !this.sentenceQueues.get(id)?.includes(item)) { return; }
      const failure = error as ApiFailure;
      item.state = failure instanceof ApiFailure && failure.status >= 400 && failure.status < 500 && ![408,429].includes(failure.status) ? 'failed' : 'unconfirmed';
      item.error = failure.message || '暂未收到发送确认';
      if (this.current?.id === id) { this.renderOwn(); }
    }
  }

  private confirmSentence(message: Message): void {
    const queue = this.sentenceQueues.get(message.conversationId);
    if (!queue) { return; }
    const index = queue.findIndex((entry: OutgoingSentence) => entry.id === message.clientMessageId);
    if (index < 0) { return; }
    queue.splice(index,1);
    const current = this.drafts.get(message.conversationId); if(current?.awaitingInput){current.status='已说完';}
    if (!queue.length) { this.sentenceQueues.delete(message.conversationId); }
    this.pumpSentences(message.conversationId).catch(() => {});
  }

  async retrySentence(): Promise<void> {
    const id = this.current?.id, item = id ? this.sentenceQueues.get(id)?.[0] : null;
    if (!id || !item || !['failed','unconfirmed'].includes(item.state)) { return; }
    item.state = 'queued'; item.error = ''; await this.pumpSentences(id);
  }

  editFailedSentence(): void {
    const id = this.current?.id, item = id ? this.sentenceQueues.get(id)?.[0] : null;
    if (!id || !item || item.state !== 'failed' || this.parkedDrafts.has(id)) { return; }
    const current = this.draft(id);
    if (current.composing || current.previewing || current.uploading) { this.notice = '请先完成当前输入或附件预览'; return; }
    this.flushDraftTimer(); this.parkedDrafts.set(id,current);
    const next = new DraftState(); next.initialized = true; next.revision = current.revision; next.shareDraft = current.shareDraft;
    next.text = item.body.text; next.textMarks = normalizeMarks(next.text,item.body.textMarks || []); next.media = item.media.slice(); next.stickerId = item.body.stickerId || '';
    next.reply = item.reply; next.reference = item.reference; next.editingId = item.id;
    next.selection = textSelection(next.text,{start:next.text.length,end:next.text.length,direction:'forward',focused:true});
    item.state = 'editing'; this.drafts.set(id,next); this.renderOwn(); this.draftPublisher.request(true);
  }

  cancelSentenceEdit(): void {
    const id = this.current?.id, current = id ? this.draft(id) : null, parked = id ? this.parkedDrafts.get(id) : null;
    if (!id || !current || !parked) { return; }
    this.flushDraftTimer(); const item = this.sentenceQueues.get(id)?.find((entry: OutgoingSentence) => entry.id === current.editingId);
    if (item) { item.state = 'failed'; }
    parked.revision = Math.max(parked.revision,current.revision); parked.shareDraft = current.shareDraft;
    this.parkedDrafts.delete(id); this.drafts.set(id,parked); this.renderOwn(); this.draftPublisher.request(true);
  }

  get sentenceNeedsAttention(): boolean {
    const state = this.outgoingPreview?.state;
    return state === 'failed' || state === 'unconfirmed' || state === 'editing';
  }

  sentenceStatus(): string {
    const item = this.outgoingPreview;
    if (!item) { return ''; }
    if (item.state === 'sending') { return '发送中'; }
    if (item.state === 'unconfirmed') { return '未确认'; }
    if (item.state === 'failed') { return '未发出'; }
    if (item.state === 'editing') { return '正在修改 · 新草稿已暂存'; }
    return item.state === 'queued' ? '等待发送' : '';
  }

  async placeSticker(stickerId:string,point:StickerPlacement):Promise<void> {
    const id=this.current?.id;if(!id||!this.user||!this.foreground||this.page!=='live'||!this.connected||this.current?.status!=='active'||!ownSticker(stickerId)){return;}
    if(Array.from(this.placementRooms.values()).filter((room:string)=>room===id).length>=4){this.notice='先重试或取消尚未确认的贴纸';return;}
    const body:SendBody={text:'',stickerId,placement:point,clientMessageId:util.generateRandomUUID()};
    this.localPlacedEffects.add(body.clientMessageId);if(this.localPlacedEffects.size>256){this.localPlacedEffects.delete(this.localPlacedEffects.values().next().value);}
    this.showLiveFeedback(stickerId,false,this.user.id,'local:'+body.clientMessageId,point);
    this.placedSends.set(body.clientMessageId,body);this.placementRooms.set(body.clientMessageId,id);this.rememberSticker(stickerId).catch(()=>{});await this.submitPlacedSticker(id,body);
  }
  async retryPlacedSticker():Promise<void>{const id=this.current?.id;if(!id||this.current?.status!=='active'){return;}const key=Array.from(this.placedSends.keys()).find((k:string)=>this.placementRooms.get(k)===id&&this.placedErrors.has(k)&&!this.placedBusy.has(k));if(key){await this.submitPlacedSticker(id,this.placedSends.get(key)!);}}
  cancelPlacedSticker():void {const id=this.current?.id;Array.from(this.placedSends.keys()).forEach((key:string)=>{if(this.placementRooms.get(key)===id&&!this.placedBusy.has(key)){this.placedSends.delete(key);this.placedErrors.delete(key);this.placementRooms.delete(key);}});this.renderPlacementState();}
  private renderPlacementState():void {const keys=Array.from(this.placementRooms.keys()).filter((k:string)=>this.placementRooms.get(k)===this.current?.id);this.placingSticker=keys.some((k:string)=>this.placedBusy.has(k));const failed=keys.find((k:string)=>this.placedErrors.has(k));this.placementError=failed?this.placedErrors.get(failed)||'':'';}
  private async submitPlacedSticker(id:string,body:SendBody):Promise<void>{const epoch=this.authEpoch,key=body.clientMessageId;if(this.placedBusy.has(key)){return;}this.placedBusy.set(key,id);this.placedErrors.delete(key);this.renderPlacementState();
    try{const message=await this.api.request<Message>(`/conversations/${id}/messages`,http.RequestMethod.POST,JSON.stringify(body),'sticker');if(epoch===this.authEpoch&&this.user){this.applyMessage(message,true);}}
    catch(error){if(epoch===this.authEpoch&&this.placedSends.has(key)){this.placedErrors.set(key,(error as Error).message||'贴纸发送失败，请重试');}}
    finally{if(epoch===this.authEpoch){this.placedBusy.delete(key);this.renderPlacementState();}}
  }
  holdSticker(key:string):void{const old=this.momentTimers.get(key);if(old!==undefined){clearTimeout(old);}this.momentTimers.set(key,setTimeout(()=>{this.removeMoment(key);},15000));}
  private removeMoment(key:string):void{const timer=this.momentTimers.get(key);if(timer!==undefined){clearTimeout(timer);}this.momentTimers.delete(key);this.stickerMoments=this.stickerMoments.filter((m:StickerMoment)=>m.key!==key);}
  touchMoment(key:string):void {if(!this.motionAllowed()){return;}const first=this.stickerMoments.find((m:StickerMoment)=>m.key===key);if(!first){return;}const other=this.stickerMoments.find((m:StickerMoment)=>m.key!==key&&momentsTouch(first,m,Date.now()));if(other){first.collision++;other.collision++;}}
  async interactSticker(key:string,action:string,point:StickerPlacement|null=null):Promise<void>{
    const moment=this.stickerMoments.find((m:StickerMoment)=>m.key===key);if(!moment||!moment.sourceId||(action!=='arrive'&&moment.busy)||moment.returning||moment.fromOwn||moment.side!=='own'||!this.bothPresent||this.page!=='live'){return;}
    if(action==='catch'&&moment.caught){return;}const id=this.current?.id,epoch=this.authEpoch,nav=this.viewEpoch;if(!id){return;}if(action!=='arrive'){moment.busy=true;this.holdSticker(key);}
    let clientKey=moment.keys.get(action);if(!clientKey){clientKey=util.generateRandomUUID();moment.keys.set(action,clientKey);}
    if(action==='return'&&point){this.revealEvents.add(clientKey);this.showLiveFeedback(moment.stickerId,false,this.user?.id||'','local-return:'+clientKey,point,moment.sourceId,true);}
    try{const result=await this.api.request<StickerInteractionResult>(`/conversations/${id}/messages/${moment.sourceId}/sticker-interaction`,http.RequestMethod.POST,JSON.stringify({action,clientKey,clientId:this.api.clientId,placement:point}),'sticker');if(epoch!==this.authEpoch||nav!==this.viewEpoch||id!==this.current?.id){return;}moment.retryAction='';this.applyMessage(result.message,false);if(result.event){this.stickerInteractionEvent(result.event);}else{this.confirmSticker(moment.sourceId,action);}}
    catch(error){if(epoch===this.authEpoch&&nav===this.viewEpoch&&id===this.current?.id&&action!=='arrive'&&!moment.acknowledged.includes(action)){moment.retryAction=action;moment.retryPoint=point;this.holdSticker(moment.key);moment.status='未确认，点按重试';this.notice=(error as Error).message;}}
    finally{if(action!=='arrive'){moment.busy=false;}}
  }
  private confirmSticker(sourceId:string,action:string):void{this.stickerMoments.filter((m:StickerMoment)=>m.sourceId===sourceId).forEach((m:StickerMoment)=>{if(!m.acknowledged.includes(action)){m.acknowledged=m.acknowledged.concat([action]);}if(m.retryAction===action){m.retryAction='';m.retryPoint=null;}if(action==='return'){m.status='已回送';}else if(action==='catch'||!m.caught){m.status=action==='catch'?'已接住':'已到达';}if(action==='catch'){m.caught=true;}});}
  private stickerInteractionEvent(data:EventData):void{if(data.conversationId!==this.current?.id||this.page!=='live'||!this.bothPresent||!this.connected){return;}
    this.confirmSticker(data.messageId||'',data.action||'');
    if(data.action==='return'){this.showLiveFeedback(data.stickerId||'',false,data.userId||'',data.eventId||'',data.placement||null,data.messageId||'',true);}
  }
  async endRoom(): Promise<void> {
    const id=this.current?.id;if(!id||this.current?.type!=='room')return;
    this.roomEnds.add(id);this.purgeRoom(id,'本机内容已清除，正在结束房间…');this.watchRooms();await this.flushRoomEnds();
  }

  async saveProfile(nickname: string, avatar: string, animations: boolean): Promise<void> {
    const epoch = this.authEpoch;
    const body: ProfileBody = { nickname: nickname.trim(), avatar: avatar.trim(), animations: animations };
    const result = await this.api.request<User>('/me', http.RequestMethod.POST, JSON.stringify(body));
    if (epoch !== this.authEpoch || !this.user) { return; } this.user = result;
    if (!this.motionAllowed()) { this.clearFeedback(); }
    this.notice = '个人资料已保存';
  }

  setForeground(value: boolean): void {
    this.foreground = value;
    if(this.current?.type==='room'){this.roomShield=true;++this.roomVerification;if(value){this.verifyRoom();}this.watchRooms();}
    if (!value) { this.setPeerChallengeVisit(''); this.samePage.clearStars(); this.bothPresent = false; this.flushDraftTimer(); this.clearPeerDraft(); this.clearFeedback(); this.onChatSuspend(); this.onChatCleanup(); }
    this.reportPresence();
    if (value && this.user && this.connected) { this.restoreConnection(); this.refreshChallenge(); }
    if (value && this.user) { this.openPendingNotice(); this.syncCloudPush(); }
  }

  private async reportPresence(): Promise<void> {
    if (!this.user || !this.connected) { return; }
    const id = this.current?.admission==='pending'?null:this.current?.id || null;
    const revision = ++this.presenceRevision;
    const body: PresenceBody = { clientId: this.api.clientId, conversationId: id,
      view: this.foreground && id ? this.page : 'away', revision: revision, shareDraft: this.shareDraft && !this.challengeOpen,
      inChallenge: this.challengeOpen && !!this.challengeGame };
    try {
      const result = await this.api.request<Presence>('/presence', http.RequestMethod.POST, JSON.stringify(body));
      if(result.roomExpiresAt&&id&&!this.endedRooms.has(id)){if(this.current?.id===id&&(this.current.roomVersion||0)<=(result.roomVersion||0)){this.current.expiresAt=result.roomExpiresAt;this.current.roomVersion=result.roomVersion;}this.conversations.forEach((c:Conversation)=>{if(c.id===id&&(c.roomVersion||0)<=(result.roomVersion||0)){c.expiresAt=result.roomExpiresAt;c.roomVersion=result.roomVersion;}});this.watchRooms();}
      if (revision !== this.presenceRevision || id !== this.current?.id && id !== null) { return; }
      this.bothPresent = result.bothPresent && this.foreground && this.page === 'live';
      if (id && id !== this.challengeId) { this.refreshChallenge(); }
      this.peerSharing = result.peerSharing !== false;
      if (!this.bothPresent) { this.clearReveal(); }
      if (this.bothPresent && id) { this.draftPublisher.request(true); }
    } catch (error) { if (revision === this.presenceRevision) { this.bothPresent = false; this.clearReveal();if(id?.startsWith('room-')&&error instanceof ApiFailure&&[404,410].includes(error.status))this.purgeRoom(id,'本次房间已结束，本机内容已清除'); } }
  }

  private async publishDraft(id: string): Promise<void> {
    if (this.challengeOpen || !this.shareDraft || !this.connected || !this.foreground || this.page !== 'live' || this.current?.id !== id || !this.bothPresent || this.current.status !== 'active') { return; }
    const state = this.draft(id);
    if (state.sent || state.composing || state.awaitingInput || this.sending) { return; }
    const body: DraftBody = { clientId: this.api.clientId, text: state.text, textMarks:normalizeMarks(state.text,state.textMarks), selection:textSelection(state.text,state.selection), revision: ++state.revision };
    try { await this.api.request<Ok>(`/conversations/${id}/draft`, http.RequestMethod.POST, JSON.stringify(body), 'draft'); }
    catch (_) { /* Drafts remain local and are retried after reconnection. */ }
  }

  private restoreConnection(): void {
    if (!this.user) { return; }
    this.syncCloudPush();
    // SSE invalidations can be missed while offline. Reconnect is a fresh
    // authorization boundary for references, social detail and private media.
    this.flushRoomEnds().catch(()=>{});
    if(this.current?.type==='room'){this.verifyRoom();this.refresh().catch(()=>{});return;}
    this.invalidateSocial();
    this.refresh().catch(() => {});
    if (this.current) { this.loadDetail(this.current.id, this.viewEpoch).catch(() => {}); }
    this.reportPresence();
  }

  private maskReference(message: Message): Message {
    return { draftFence:message.draftFence, id: message.id, conversationId: message.conversationId, senderId: message.senderId, clientMessageId: message.clientMessageId, text: message.text, createdAt: message.createdAt, sequence: message.sequence,
      reference: message.reference ? { type: message.reference.type, id: message.reference.id, itemId: message.reference.itemId, available: false, label: '引用权限正在更新', text: '', mediaIds: [] } : undefined,
      kind: message.kind, stickerId: message.stickerId, placement: message.placement, media: message.media, replyTo: message.replyTo, reactions: message.reactions, effect: message.effect };
  }
  private invalidateSocial(): void {
    ++this.socialEpoch; ++this.historyEpoch;
    this.messages = this.messages.map((message: Message): Message => this.maskReference(message));
    this.contextMessages = this.contextMessages.map((message: Message): Message => this.maskReference(message));
    this.lastMessages.forEach((messages: Message[], id: string) => { this.lastMessages.set(id, messages.map((message: Message): Message => this.maskReference(message))); });
    if (this.current && this.page === 'history') { this.refreshHistoryMessages().catch(() => {}); }
    if (this.referenceLabel) { this.referenceLabel = '引用权限将在发送时重新确认'; }
    this.onSocialChanged();
  }
  private handleEvent(event: ServerEvent): void {
    const data = event.data;
    if (event.type === 'blocks.changed') {
      this.onBlocksChanged(data.peerId || '', data.blocked === true);
      return;
    }
    if (event.type === 'same-page.changed') { this.samePage.refresh(); return; }
    if (event.type === 'challenge.changed') { if (data.conversationId === this.current?.id) { this.refreshChallenge(); } return; }
    // The server validates both live participants. A just-arrived presence
    // event and an in-flight presence response can briefly disagree locally.
    if (event.type === 'paper.knock') { this.samePage.receive(data,this.current?.id || '',this.connected && this.foreground && this.page === 'live' && this.current?.status==='active' && data.userId !== this.user?.id); return; }
    if(event.type==='room.ended'&&data.conversationId){this.purgeRoom(data.conversationId,'本次房间已结束，本机内容已清除');this.watchRooms();return;}
    if(event.type==='room.updated'){this.refresh().catch(()=>{});return;}
    if (event.type === 'conversation.list-changed' && data.conversationId) {
      this.onCalendarChanged();
      ++this.listMutationEpoch; this.applyHistoryCutoff(data.conversationId, data.clearBeforeSequence || 0, data.clearVersion || 0);
      if (data.hidden) { this.conversations = this.conversations.filter((item: Conversation) => item.id !== data.conversationId); }
      if (this.current?.id === data.conversationId && data.action === 'delete') { this.leaveConversation(); }
      this.refresh().catch(() => {}); return;
    }
    if (event.type === 'profile.changed') {
      ++this.accountPresenceEpoch;
      if (data.userId === this.user?.id && data.presenceChanged) { this.pauseStatusNotifications(true); }
      this.friends = this.friends.map((user: User): User => { if (user.id === data.userId) { user.presence = null; } return user; });
      this.conversations = this.conversations.map((item: Conversation): Conversation => { const peer = item.peer; if (peer && peer.id === data.userId) { peer.presence = null; item.peerOnline = null; } return item; });
      const current = this.current, peer = current?.peer;
      if (current && peer && peer.id === data.userId) { peer.presence = null; current.peerOnline = null; }
      if (data.accessChanged) { this.invalidateSocial(); } else { this.onProfileUpdated(); } this.refresh().catch(() => {});
    }

    if (event.type === 'state.changed') { this.refresh().catch(() => {}); }
    if (event.type === 'message.created' && data.message) { this.notifyFriend(data.message); this.applyMessage(data.message, true); }
    if (event.type === 'chat.preferences') { this.loadChatPreferences().catch(() => {}); }
    if (data.conversationId !== this.current?.id) { return; }
    if(event.type==='chat.writing-style' && data.userId===this.current?.peer?.id && data.writingStyle) {this.peerLiveStyle=writingStyle(data.writingStyle);}
    if (event.type === 'chat.changed') {
      if (this.current) { this.loadDetail(this.current.id, this.viewEpoch).catch(() => {}); }
        if (this.page === 'history' && data.messageId) { this.refreshHistoryMessages(data.messageId).catch(() => {}); }
    }
    if(event.type==='chat.sticker-interaction'){this.stickerInteractionEvent(data);}
    if (event.type === 'chat.live-reaction' && this.bothPresent && this.foreground && this.page === 'live') { this.showLiveFeedback(data.emoji || '', false, data.userId || '', data.eventId || ''); }
    if (event.type === 'presence.changed') {
      this.peerSharing = data.peerSharing !== false;
      this.bothPresent = !!data.bothPresent && this.foreground && this.page === 'live';
      this.setPeerChallengeVisit(data.peerChallengeVisit || '');
      if (this.bothPresent && this.current?.id !== this.challengeId) { this.refreshChallenge(); }
      if (!this.bothPresent) { this.samePage.clearStars(); this.clearPeerDraft(); this.clearReveal(); }
      else if (this.current) { this.draftPublisher.request(true); }
    }
    if (event.type === 'draft.changed' && this.bothPresent && data.userId !== this.user?.id) {
      const key = `${data.conversationId}:${data.userId}:${data.clientId}`;
      const revision = data.revision || 0;
      if (revision <= (this.peerRevisions.get(key) || 0)) { return; }
      this.peerRevisions.set(key, revision); this.peerDraftClientId = data.clientId || ''; this.peerDraftRevision = revision;
      const nextText=data.text || '';
      if(nextText!==this.peerText || JSON.stringify(data.selection)!==JSON.stringify(this.peerSelection) || !this.peerTyping) {clearTimeout(this.peerWritingTimer);this.peerWriting=!!nextText;this.peerWritingTimer=setTimeout(() => {this.peerWriting=false;},1400);}
      this.peerTextMarks=normalizeMarks(nextText,data.textMarks||[]);this.peerSelection=textSelection(nextText,data.selection||null);this.peerText=nextText;this.peerTyping=true;this.peerLiveStyle=writingStyle(data.writingStyle || null);
    }
    if (event.type === 'draft.cleared' && data.userId !== this.user?.id) { this.clearPeerDraft(); }
  }

  private applyMessage(message: Message, feedback: boolean): void {
    if(this.endedRooms.has(message.conversationId)||message.conversationId.startsWith('room-')&&!this.conversations.some((c:Conversation)=>c.id===message.conversationId)&&this.current?.id!==message.conversationId)return;
    if ((message.sequence || 0) <= (this.clearedSequences.get(message.conversationId) || 0)) { return; }
    this.onCalendarChanged();
    this.stickerMoments.filter((m:StickerMoment)=>m.key==='local:'+message.clientMessageId).forEach((m:StickerMoment)=>{m.sourceId=message.id;});
    if(message.placement&&message.senderId===this.user?.id){this.placedSends.delete(message.clientMessageId);this.placedErrors.delete(message.clientMessageId);this.placementRooms.delete(message.clientMessageId);this.placedBusy.delete(message.clientMessageId);this.renderPlacementState();}
    const saved = this.lastMessages.get(message.conversationId) || [];
    const previous = saved.find((item: Message) => item.senderId === message.senderId);
    const older = !!previous && (previous.sequence || 0) > (message.sequence || 0);
    const latest = older && previous ? previous : message;
    if (!older) {
      this.messageMutations.set(`${message.conversationId}:${message.senderId}`, ++this.messageEpoch);
      this.lastMessages.set(message.conversationId, saved.filter((item: Message) => item.senderId !== message.senderId).concat([message]));
    }
    // Confirm only the immutable submitted sentence; the editor belongs to the next draft.
    if (message.senderId === this.user?.id && !message.placement) { this.confirmSentence(message); }
    if (message.conversationId === this.current?.id) {
      this.contextMessages = this.mergeHistory(this.contextMessages.filter((item: Message) => item.id !== message.id).concat([message])).slice(-6);
      if (feedback && this.challengeOpen && message.senderId === this.current?.peer?.id &&
        (message.sequence || 0) > this.challengeChatSequence) {
        this.challengeChatSequence = message.sequence || 0;
        if (!this.challengeChatOpen) {
          this.challengeChatLatest = message;
          ++this.challengeChatUnread;
        }
      }
      if (message.senderId === this.user?.id) { this.renderOwn(); }
      else if (!older && !message.placement) {
        const fence = message.draftFence;
        const newerDraft = this.peerTyping && !!fence && (this.peerDraftClientId !== fence.clientId || this.peerDraftRevision > fence.revision);
        if (!newerDraft) { this.clearPeerDraft(); this.peerText = message.text; }
      }
      if (this.page === 'history' && !this.messages.some((item: Message) => item.id === message.id)) {
        if (this.hasNewer) { /* Keep a contiguous window around the search hit. */ }
        else { this.messages = this.mergeHistory(this.messages.concat([message])); }
      }
      if (this.foreground && (this.page === 'live' || this.page === 'history' && !this.hasNewer && !this.historyFromSearch)) { this.markRead(message.conversationId); }
      if (feedback && !older && !this.animatedIds.has(message.id)) {
        this.animatedIds.add(message.id);
        if (this.animatedIds.size > 512) { this.animatedIds.delete(this.animatedIds.values().next().value); }
        if (message.stickerId && ownSticker(message.stickerId) && !this.localPlacedEffects.has(message.clientMessageId)) { this.showLiveFeedback(message.stickerId, false, message.senderId, message.id, message.placement || null,message.id); }
        else if (message.effect) { this.showLiveFeedback(message.effect, true, message.senderId, message.id); }
        if (this.motionAllowed() && this.page === 'live' && this.foreground) {
          this.starSide = message.senderId === this.user?.id ? 'own' : 'peer';
          if (this.starTimer >= 0) { clearTimeout(this.starTimer); }
          this.starTimer = setTimeout(() => { this.starSide = ''; }, 850);
          
        }
      }
    } else { this.animatedIds.add(message.id); }
    this.refresh().catch(() => {});
    if (message.conversationId === this.current?.id) { this.updateLatestRich(); }
  }

  private clearPeerDraft(): void {
    clearTimeout(this.peerWritingTimer);this.peerWriting=false;this.peerLiveStyle=null;this.peerTextMarks=[];this.peerSelection=null;
    this.peerTyping = false; this.peerDraftClientId = ''; this.peerDraftRevision = -1;
    const prefix = `${this.current?.id || ''}:`;
    this.peerRevisions.forEach((_revision: number, key: string) => { if (key.startsWith(prefix)) { this.peerRevisions.delete(key); } });
    const saved = this.lastMessages.get(this.current?.id || '') || [];
    this.peerText = saved.find((message: Message) => message.senderId !== this.user?.id)?.text || '';
  }
  private preserveEnded(conversation: Conversation): Conversation {
    if(conversation.type==='room'){const previous=this.current?.id===conversation.id?this.current:this.conversations.find((c:Conversation)=>c.id===conversation.id);if(previous&&(previous.roomVersion||0)>(conversation.roomVersion||0))return previous;}
    if (conversation.status === 'ended') { this.endedRooms.add(conversation.id); }
    if (!this.endedRooms.has(conversation.id)) { return conversation; }
    return { id: conversation.id, type: conversation.type, title: conversation.title, status: 'ended', peer: conversation.peer,
      inviteCode: null, peerOnline: conversation.peerOnline, lastMessage: conversation.lastMessage, createdAt: conversation.createdAt, unreadCount: conversation.unreadCount, hidden: conversation.hidden, markedUnread: conversation.markedUnread, unreadVersion: conversation.unreadVersion, clearBeforeSequence: conversation.clearBeforeSequence, clearVersion: conversation.clearVersion };
  }
  private draft(id: string): DraftState {
    let state = this.drafts.get(id);
    if (!state) { state = new DraftState(); this.drafts.set(id, state); }
    return state;
  }
  private resetChallenge(): void {
    ++this.challengeSerial; ++this.challengeEpoch; ++this.challengeWorksSerial;
    this.challengeId = ''; this.challengeGame = null;
    this.challengeText = ''; this.challengeGap = 0; this.suspendedChallengeDraft = null;
    this.challengeTotal=1; this.challengeCompleted=0; this.challengeWorkCount=0; this.challengeWorks=[];
    this.challengeWorksLoading=false; this.challengeWorksError='';
    this.challengeOpen = false; this.challengeReady = false;
    this.challengeChatOpen = false; this.challengeChatSequence = 0; this.clearChallengeChatAlert();
    this.challengeBusy = false; this.challengeError = '';
    this.peerChallengeVisit = ''; this.seenPeerChallengeVisit = ''; this.peerChallengeUnread = false;
  }

  get challengeReminderVisible(): boolean { return !!this.peerChallengeVisit && !this.challengeOpen; }

  get challengeEntryEnabled(): boolean {
    return this.connected && !this.challengeBusy && (this.bothPresent || !!this.challengeGame || !!this.peerChallengeVisit);
  }

  private setPeerChallengeVisit(value: string): void {
    const visit = this.foreground && this.connected && this.page === 'live' && this.current?.status === 'active' ? value : '';
    if (visit === this.peerChallengeVisit) { return; }
    this.peerChallengeVisit = visit;
    if (visit && this.challengeOpen) { this.seenPeerChallengeVisit = visit; }
    this.peerChallengeUnread = !!visit && visit !== this.seenPeerChallengeVisit;
  }

  markChallengeSeen(): void {
    this.challengeSeen = true;
    try { this.pref?.putSync('sentenceChallengeSeen',true); this.pref?.flush().catch(() => {}); } catch (_) {}
  }

  private validChallenge(id: string, token: string, epoch: number): boolean {
    return epoch === this.challengeEpoch && this.api.token === token && !!this.user && this.foreground && this.page === 'live' && this.current?.id === id;
  }

  private applyChallenge(result: SentenceChallengeResult): void {
    const game = result.game;
    const previous = this.challengeGame;
    if (game && previous?.id === game.id && previous.revision > game.revision) { return; }
    const completed = result.completed || 0, workCount = result.workCount || completed;
    if (this.challengeReady && (completed < this.challengeCompleted || workCount < this.challengeWorkCount)) { return; }
    this.challengeTotal=result.total || 1;
    this.challengeCompleted=completed;
    this.challengeWorkCount=workCount;
    if (game?.id !== previous?.id) {
      if (game?.replacesActiveGame && previous?.status === 'playing') {
        this.suspendedChallengeDraft = {id:previous.id, revision:previous.revision, text:this.challengeText, gap:this.challengeGap};
      }
      const saved = this.suspendedChallengeDraft;
      if (saved && game?.id === saved.id && game.revision === saved.revision) {
        this.challengeText = saved.text;
        this.challengeGap = saved.gap;
      } else {
        this.challengeText = '';
        this.challengeGap = game?.last ? game.last.at + game.last.size : 0;
      }
      if (!game?.replacesActiveGame) { this.suspendedChallengeDraft = null; }
      this.challengeError = '';
    } else if (game && previous && game.revision > previous.revision && game.last) {
      this.challengeGap = game.last.at + game.last.size;
    }
    this.challengeGame = game;
    if (!game && this.challengeOpen) { this.setChallengeMode(false); }
    else if (this.challengeOpen && !previous) { this.reportPresence(); }
  }

  async refreshChallenge(): Promise<void> {
    const current = this.current;
    if (!this.user || !this.connected || !this.foreground || this.page !== 'live' || !current?.peer || current.status !== 'active' || current.admission === 'pending') { return; }
    const id = current.id, token = this.api.token, epoch = this.challengeEpoch, serial = ++this.challengeSerial;
    this.challengeId = id;
    try {
      const result = await this.api.request<SentenceChallengeResult>(`/conversations/${id}/sentence-challenge`);
      if (serial !== this.challengeSerial || !this.validChallenge(id,token,epoch)) { return; }
      this.challengeReady = true;
      this.applyChallenge(result);
    } catch (error) {
      if (serial !== this.challengeSerial || !this.validChallenge(id,token,epoch)) { return; }
      // Let the next presence update retry a challenge response that did not arrive.
      this.challengeId = '';
      if (error instanceof ApiFailure && [401,403,404,410].includes(error.status)) {
        this.challengeReady = false;
        this.challengeWorks=[];
        this.applyChallenge({game:null});
      }
    }
  }

  async loadChallengeWorks(): Promise<void> {
    const id = this.current?.id || '', token = this.api.token, epoch = this.challengeEpoch, serial = ++this.challengeWorksSerial;
    if (!id || !this.validChallenge(id,token,epoch)) { return; }
    this.challengeWorksLoading = true; this.challengeWorksError = '';
    try {
      const result = await this.api.request<SentenceWorksResult>(`/conversations/${id}/sentence-challenge/works`);
      if (serial === this.challengeWorksSerial && this.validChallenge(id,token,epoch)) { this.challengeWorks = result.works.slice().reverse(); }
    } catch (error) {
      if (serial === this.challengeWorksSerial && this.validChallenge(id,token,epoch)) {
        this.challengeWorks = [];
        this.challengeWorksError = (error as Error).message || '暂时无法读取通关记录';
      }
    } finally {
      if (serial === this.challengeWorksSerial && this.validChallenge(id,token,epoch)) { this.challengeWorksLoading = false; }
    }
  }

  setChallengeMode(show: boolean): void {
    if (this.challengeOpen === show) { return; }
    this.flushDraftTimer();
    this.challengeOpen = show;
    if (show) {
      this.seenPeerChallengeVisit = this.peerChallengeVisit;
      this.peerChallengeUnread = false;
    }
    this.challengeChatOpen = false;
    this.clearChallengeChatAlert();
    this.challengeError = '';
    this.chatPanel = '';
    this.reportPresence();
  }

  private clearChallengeChatAlert(): void {
    this.challengeChatUnread = 0;
    this.challengeChatLatest = null;
  }

  setChallengeChatOpen(open: boolean): void {
    this.challengeChatOpen = this.challengeOpen && open;
    if (this.challengeChatOpen) { this.clearChallengeChatAlert(); }
  }

  async playChallenge(action: string, gap: number = 0, text: string = '', open: boolean = false, level?: number): Promise<boolean> {
    const id = this.current?.id || '', token = this.api.token, epoch = this.challengeEpoch, serial = this.challengeSerial;
    if (!id || this.challengeBusy || !this.validChallenge(id,token,epoch)) { return false; }
    const body: SentenceChallengeAction = { action: action, clientId: this.api.clientId, id: this.challengeGame?.id, revision: this.challengeGame?.revision, gap: gap, text: text, level: level };
    this.challengeBusy = true;
    this.challengeError = '';
    try {
      const result = await this.api.request<SentenceChallengeResult>(`/conversations/${id}/sentence-challenge`,http.RequestMethod.POST,JSON.stringify(body));
      if (!this.validChallenge(id,token,epoch)) { return false; }
      if (action === 'turn' && this.challengeGame?.id === body.id) { this.challengeText = ''; }
      if (serial === this.challengeSerial) { this.applyChallenge(result); }
      if (open) { this.setChallengeMode(true); }
      this.refreshChallenge();
      return true;
    } catch (error) {
      if (this.validChallenge(id,token,epoch)) {
        if (action === 'start' && error instanceof ApiFailure && error.code === 'CHALLENGE_EXISTS') {
          await this.refreshChallenge();
          if (!this.validChallenge(id,token,epoch)) { return false; }
          if (this.challengeGame) { if (open) { this.setChallengeMode(true); } return true; }
        }
        this.challengeError = error instanceof ApiFailure && error.status === 404 && error.code === 'NOT_FOUND'
          ? '当前服务版本不支持一起扩写，请更新服务后重试。'
          : (error as Error).message || '扩写暂时无法继续';
        this.refreshChallenge();
      }
      return false;
    } finally {
      if (epoch === this.challengeEpoch && this.api.token === token) { this.challengeBusy = false; }
    }
  }
  private renderOwn(): void {
    this.renderPlacementState();
    const state = this.draft(this.current?.id || '');
    this.sending = false;
    const id = this.current?.id || '', queue = this.sentenceQueues.get(id) || [];
    const pending = queue[0];
    this.outgoingPreview = pending ? {id:pending.id,conversationId:pending.conversationId,body:pending.body,state:pending.state,error:pending.error,text:pending.text,label:pending.label,media:pending.media,reply:pending.reply,reference:pending.reference} : null;
    this.queuedCount = Math.max(0,queue.length-1); this.editingSentence = !!state.editingId;
    this.ownTextMarks=state.textMarks.slice();this.ownSelection=state.selection;this.markUndoAvailable=state.markUndo.length>0;
    this.ownText = state.text; this.ownSent = false;
    this.ownStatus = state.status;
    this.composing = state.composing;
    this.referenceLabel = state.sent ? '' : state.referenceLabel;
    this.stickerDraft = state.sent ? '' : state.stickerId;
    this.attachmentDrafts = state.sent ? [] : state.media.slice();
    this.replyDraft = state.sent ? null : state.reply;
    this.updateLatestRich();
    ++this.version;
  }
  private flushDraftTimer(): void {this.draftPublisher.reset();this.api.cancelScope('draft');clearTimeout(this.ownWritingTimer);this.ownWriting=false;}
  private clearReveal(): void {this.momentTimers.forEach((timer:number)=>{clearTimeout(timer);});this.momentTimers.clear();this.stickerMoments=[]; if (this.feedbackTimer >= 0) { clearTimeout(this.feedbackTimer); this.feedbackTimer = -1; } this.liveFeedback = ''; this.effect = ''; this.revealSticker = ''; this.revealSide = ''; this.revealCount = 0; this.revealPoint = null; }
  private clearFeedback(): void { if (this.starTimer >= 0) { clearTimeout(this.starTimer); this.starTimer = -1; } this.starSide = ''; this.clearReveal(); }
  motionAllowed(): boolean { return !!this.user && !this.reducedMotion; }

  private updateLatestRich(): void {
    const messages = this.lastMessages.get(this.current?.id || '') || [];
    this.latestOwn = messages.find((message: Message) => message.senderId === this.user?.id) || null;
    this.latestPeer = messages.find((message: Message) => message.senderId !== this.user?.id) || null;
  }
  async setDraftSharing(value: boolean): Promise<void> {
    this.shareDraft = value;
    if (this.current) { this.draft(this.current.id).shareDraft = value; }
    this.flushDraftTimer();
    await this.reportPresence();
    if (value && this.current) { await this.draftPublisher.request(true); }
  }
  async loadChatPreferences(): Promise<void> {
    const epoch = this.authEpoch; const sequence = this.chatPreferencesEpoch;
    const result = await this.api.request<ChatPreferences>('/chat/preferences');
    if (epoch === this.authEpoch && sequence === this.chatPreferencesEpoch && this.user) { this.chatPreferences = result; }
  }
  async saveChatPreferences(value: ChatPreferences): Promise<void> {
    const epoch = this.authEpoch; const sequence = ++this.chatPreferencesEpoch;
    const previous = this.chatPreferences;
    value.stickerHaptics=value.stickerHaptics===undefined?previous.stickerHaptics!==false:value.stickerHaptics;
    value.writerFont=value.writerFont || previous.writerFont || 'hand';value.writerInk=value.writerInk || previous.writerInk || 'purple';value.readerFont=value.readerFont || previous.readerFont || 'original';
    this.chatPreferences = value;
    const save = async (): Promise<void> => {
      if (epoch !== this.authEpoch || !this.user) { return; }
      const result = await this.api.request<ChatPreferences>('/chat/preferences', http.RequestMethod.POST, JSON.stringify(value));
      if (epoch === this.authEpoch && sequence === this.chatPreferencesEpoch && this.user) { this.chatPreferences = result; }
    };
    const task = this.preferenceQueue.then(save, save); this.preferenceQueue = task.catch(() => {});
    try { await task; }
    catch (error) { if (epoch === this.authEpoch && sequence === this.chatPreferencesEpoch && this.user) { this.chatPreferences = previous; } throw new Error((error as Error).message || '表情偏好保存失败'); }
  }
  async setStickerHaptics(enabled:boolean):Promise<void> {const next=this.stickerPreferences();next.stickerHaptics=enabled;await this.saveChatPreferences(next);}
  async setWritingAppearance(font: string, ink: string, reader: string): Promise<void> {
    const next=this.stickerPreferences();next.writerFont=font;next.writerInk=ink;next.readerFont=reader;await this.saveChatPreferences(next);
  }
  async setChatLayout(layout: string): Promise<void> {
    await this.saveChatPreferences({ layout: layout, favoriteEmoji: this.chatPreferences.favoriteEmoji, recentEmoji: this.chatPreferences.recentEmoji, favoriteStickers: this.chatPreferences.favoriteStickers, recentStickers: this.chatPreferences.recentStickers, stickerPack: this.chatPreferences.stickerPack });
    if (layout === 'context') { await this.loadChatContext(); }
  }
  async loadChatContext(): Promise<void> {
    const id = this.current?.id; const nav = this.viewEpoch; const epoch = this.authEpoch; const sequence = ++this.contextEpoch;
    if (!id) { return; }
    const result = await this.api.request<HistoryResult>(`/conversations/${id}/messages?limit=6`);
    if (id === this.current?.id && nav === this.viewEpoch && epoch === this.authEpoch && sequence === this.contextEpoch) { this.contextMessages = this.mergeHistory(result.messages.concat(this.contextMessages)).slice(-6); }
  }
  private stickerPreferences(pack: string = this.chatPreferences.stickerPack): ChatPreferences {
    return { layout: this.chatPreferences.layout, favoriteEmoji: [], recentEmoji: [], favoriteStickers: this.chatPreferences.favoriteStickers, recentStickers: this.chatPreferences.recentStickers || [], stickerPack: pack || 'jelly' };
  }
  async setStickerPack(pack: string): Promise<void> { if (pack === 'jelly' || pack === 'doodle') { await this.saveChatPreferences(this.stickerPreferences(pack)); } }
  async rememberSticker(id: string): Promise<void> {
    if(this.current?.type==='room')return;
    if (!ownSticker(id)) { return; }
    const next = this.stickerPreferences(); next.recentStickers = [id].concat(next.recentStickers.filter((item: string) => item !== id)).slice(0, 48);
    await this.saveChatPreferences(next);
  }
  async favoriteSticker(id: string): Promise<void> {
    if(this.current?.type==='room')return;
    if (!ownSticker(id)) { return; }
    const next = this.stickerPreferences(); const saved = next.favoriteStickers;
    next.favoriteStickers = saved.includes(id) ? saved.filter((item: string) => item !== id) : saved.concat([id]).slice(-48);
    await this.saveChatPreferences(next);
  }
  async loadChatExtras(): Promise<void> {
    const id = this.current?.id; const epoch = this.authEpoch; const nav = this.viewEpoch; const sequence = ++this.chatExtrasEpoch;
    if (!id) { return; }
    const expressions = await this.api.request<ExpressionResult>(`/conversations/${id}/expressions`);
    if (epoch !== this.authEpoch || nav !== this.viewEpoch || id !== this.current?.id || sequence !== this.chatExtrasEpoch) { return; }
    this.expressions = expressions.expressions.filter((item: ChatExpression) => item.kind === 'sticker' && ownSticker(item.value));
    const codewords = await this.api.request<CodewordResult>(`/conversations/${id}/codewords`);
    if (epoch === this.authEpoch && nav === this.viewEpoch && id === this.current?.id && sequence === this.chatExtrasEpoch) { this.codewords = codewords.codewords; }
  }
  async searchConversation(query: string): Promise<void> {
    const id = this.current?.id; const epoch = this.authEpoch; const sequence = ++this.chatSearchEpoch;
    this.chatSearchQuery = query;
    if (!id || !query.trim()) { this.chatSearch = []; return; }
    const result = await this.api.request<ChatSearchResult>(`/conversations/${id}/search?q=${encodeURIComponent(query.trim())}`);
    if (epoch === this.authEpoch && sequence === this.chatSearchEpoch && id === this.current?.id) { this.chatSearch = result.messages; }
  }
  async locateChatMessage(id: string, query: string = ''): Promise<void> {
    if (!this.current) { return; }
    this.chatPanel = ''; this.clearFeedback(); this.flushDraftTimer();
    this.navigate('history'); this.historyFromSearch = false; this.historyQuery = query; this.reportPresence();
    await this.loadHistory(false, false, id);
  }
  private prepareRichDraft(): DraftState | null {
    if (!this.current || this.current.status !== 'active' || this.sending) { return null; }
    const draft = this.draft(this.current.id);
    draft.initialized = true;
    if (draft.sent) { draft.textMarks=[];draft.markUndo=[];draft.text = ''; draft.reference = null; draft.referenceLabel = ''; draft.stickerId = ''; draft.media = []; draft.reply = null; }
    draft.sent = false; draft.pendingId = ''; draft.pendingFingerprint = ''; draft.status = '准备发送';
    return draft;
  }
  selectSticker(id: string): void {
    if (!ownSticker(id)) { return; }
    if (this.current && this.draft(this.current.id).uploading > 0) { this.notice = '附件正在准备，请稍后选择表情'; return; }
    const draft = this.prepareRichDraft(); if (!draft) { return; }
    draft.media.forEach((media: ChatMedia) => { this.discardMedia(media.id); });
    draft.stickerId = id; draft.media = []; this.chatPanel = ''; this.renderOwn(); this.rememberSticker(id).catch(() => {});
  }
  removeAttachment(id: string = ''): void {
    const draft = this.prepareRichDraft(); if (!draft) { return; }
    draft.media.filter((media: ChatMedia) => !id || media.id === id).forEach((media: ChatMedia) => { this.discardMedia(media.id); });
    if (id) { draft.media = draft.media.filter((media: ChatMedia) => media.id !== id); } else { draft.stickerId = ''; draft.media = []; }
    this.renderOwn();
  }
  setReply(message: Message | null): void {
    const draft = this.prepareRichDraft(); if (!draft) { return; }
    this.shareDraft = draft.shareDraft;
    draft.reply = message; this.chatPanel = '';
    if (this.page === 'history') { this.navigate('live'); this.historyFromSearch = false; this.reportPresence(); }
    this.renderOwn();
  }
  async uploadChatMedia(bytes: ArrayBuffer, kind: string): Promise<void> {
    const id = this.current?.id; const epoch = this.authEpoch; const nav = this.viewEpoch;
    if (!id || this.current?.status !== 'active') { return; }
    const currentDraft = this.draft(id);
    if (kind === 'image' && !currentDraft.sent && currentDraft.media.length >= 9 && currentDraft.media.every((media: ChatMedia) => media.kind === 'image')) { throw new Error('一次最多发送九张图片'); }
    const uploadToken = this.api.token; const uploadBaseURL = this.api.baseURL;
    currentDraft.initialized = true; ++currentDraft.uploading;
    try {
    const result = await this.api.binary(`/conversations/${id}/media?kind=${kind}`, bytes, kind === 'voice' ? 'audio/wav' : 'image/jpeg');
    const envelope = JSON.parse(util.TextDecoder.create('utf-8').decodeToString(new Uint8Array(result))) as Envelope<ChatMedia>;
    if (!envelope.data) { throw new Error(envelope.error?.message || '附件上传失败，请重试'); }
    if (epoch !== this.authEpoch || nav !== this.viewEpoch || id !== this.current?.id) {
      const cleanup = new ApiClient(); cleanup.baseURL = uploadBaseURL; cleanup.token = uploadToken;
      cleanup.request<Ok>(`/chat/media/${encodeURIComponent(envelope.data.id)}/discard`, http.RequestMethod.POST, '{}').catch(() => {});
      return;
    }
    const draft = this.prepareRichDraft(); if (!draft) { return; }
    draft.stickerId = '';
    if (kind === 'voice' || draft.media.some((media: ChatMedia) => media.kind !== 'image')) { draft.media.forEach((media: ChatMedia) => { this.discardMedia(media.id); }); }
    draft.media = kind === 'voice' || draft.media.some((media: ChatMedia) => media.kind !== 'image') ? [envelope.data] : draft.media.concat([envelope.data]).slice(0, 9);
    this.renderOwn();
    } finally { currentDraft.uploading = Math.max(0, currentDraft.uploading - 1); }
  }
  setChatPreview(value: boolean, conversationId: string): void {
    const draft = value && this.user && this.current?.id === conversationId ? this.draft(conversationId) : this.drafts.get(conversationId);
    if (draft) { draft.previewing = value; if (value) { draft.initialized = true; } }
  }
  async chatBinary(id: string, edge: number = 0): Promise<ArrayBuffer> { return this.api.binary('/chat/media/' + encodeURIComponent(id) + (edge ? '?edge=' + edge : ''), null, 'image/jpeg', edge ? 'chat-media' : ''); }
  private discardMedia(id: string): void { if(Array.from(this.sentenceQueues.values()).some((queue:OutgoingSentence[])=>queue.some((item:OutgoingSentence)=>item.media.some((media:ChatMedia)=>media.id===id)))){return;}this.api.request<Ok>(`/chat/media/${encodeURIComponent(id)}/discard`, http.RequestMethod.POST, '{}').catch(() => {}); }
  async reactToMessage(message: Message, emoji: string): Promise<void> {
    const id = this.current?.id;
    if (!id || message.conversationId !== id || this.current?.status !== 'active') { return; }
    const own = message.reactions?.find((reaction) => reaction.userIds.includes(this.user?.id || ''));
    await this.api.request<Ok>(`/conversations/${id}/messages/${message.id}/reaction`, http.RequestMethod.POST, JSON.stringify({ emoji: own?.emoji === emoji ? '' : emoji }));
  }
  async addExpression(kind: string, value: string, label: string): Promise<void> {
    const id = this.current?.id; if (!id) { return; }
    await this.api.request<Ok>(`/conversations/${id}/expressions`, http.RequestMethod.POST, JSON.stringify({ kind: kind, value: value, label: label, clientKey: util.generateRandomUUID() }));
    if (this.current?.id === id) { await this.loadChatExtras(); }
  }
  async deleteExpression(expression: ChatExpression): Promise<void> {
    const id = this.current?.id; if (!id || expression.ownerId !== this.user?.id) { return; }
    await this.api.request<Ok>(`/conversations/${id}/expressions/${expression.id}/delete`, http.RequestMethod.POST, '{}');
    if (this.current?.id === id) { await this.loadChatExtras(); }
  }
  async addCodeword(phrase: string, effect: string): Promise<void> {
    const id = this.current?.id; if (!id) { return; }
    await this.api.request<Ok>(`/conversations/${id}/codewords`, http.RequestMethod.POST, JSON.stringify({ phrase: phrase, effect: effect, clientKey: util.generateRandomUUID() }));
    if (this.current?.id === id) { await this.loadChatExtras(); }
  }
  async acceptCodeword(codeword: ChatCodeword): Promise<void> {
    const id = this.current?.id; if (!id) { return; }
    await this.api.request<Ok>(`/conversations/${id}/codewords/${codeword.id}/accept`, http.RequestMethod.POST, JSON.stringify({ accepted: !codeword.acceptedBy.includes(this.user?.id || '') }));
    if (this.current?.id === id) { await this.loadChatExtras(); }
  }
  async deleteCodeword(codeword: ChatCodeword): Promise<void> {
    const id = this.current?.id; if (!id || codeword.ownerId !== this.user?.id) { return; }
    await this.api.request<Ok>(`/conversations/${id}/codewords/${codeword.id}/delete`, http.RequestMethod.POST, '{}');
    if (this.current?.id === id) { await this.loadChatExtras(); }
  }
  async liveReaction(emoji: string): Promise<void> {
    const id = this.current?.id; if (!id || !this.bothPresent || !this.connected || !this.foreground || !ownSticker(emoji)) { return; }
    const epoch = this.authEpoch;
    await this.api.request<Ok>(`/conversations/${id}/live-reaction`, http.RequestMethod.POST, JSON.stringify({ clientId: this.api.clientId, emoji: emoji }));
    if (id === this.current?.id && epoch === this.authEpoch) { this.rememberSticker(emoji).catch(() => {}); this.chatPanel = ''; }
  }
  private showLiveFeedback(value: string, effect: boolean, senderId: string = '', eventId: string = '', point: StickerPlacement | null = null,sourceId:string='',returning:boolean=false): void {
    if ((!this.bothPresent && senderId !== this.user?.id) || !this.connected || !this.foreground || this.page !== 'live' || this.current?.status !== 'active') { return; }
    const id = effect ? value === 'moon' ? 'jelly-goodnight' : value === 'hug' ? 'jelly-hug' : 'jelly-happy' : value;
    if (!ownSticker(id) || eventId && this.revealEvents.has(eventId)) { return; }
    if (eventId) { this.revealEvents.add(eventId); if (this.revealEvents.size > 256) { this.revealEvents.delete(this.revealEvents.values().next().value); } }
    const fromOwn=senderId === this.user?.id,side = point?.target === 'sender' ? fromOwn?'own':'peer' : fromOwn?'peer':'own';
    const existing=this.stickerMoments.find((m:StickerMoment)=>m.side===side);
    if(!point&&existing&&existing.stickerId===id&&existing.fromOwn===fromOwn&&Date.now()-existing.created<350){existing.count++;this.revealCount=existing.count;return;}
    this.stickerMoments.filter((m:StickerMoment)=>m.side===side).forEach((m:StickerMoment)=>{this.removeMoment(m.key);});
    const moment=new StickerMoment();moment.key=eventId||util.generateRandomUUID();moment.stickerId=id;moment.sourceId=sourceId;moment.sender=senderId;moment.fromOwn=fromOwn;moment.side=side;moment.point=point;moment.created=Date.now();moment.returning=returning;moment.duration=flightDuration(id);moment.status=returning?'回给你':fromOwn?'已送出':'送给你';
    this.stickerMoments=this.stickerMoments.concat([moment]).slice(-2);
    this.momentTimers.set(moment.key,setTimeout(()=>{this.removeMoment(moment.key);},this.motionAllowed()?(id.startsWith('jelly-')?moment.duration:650)+1400:1300));
    if (!point?.trail?.length && this.revealSticker === id && this.revealSide === side && this.revealPoint?.x === point?.x && this.revealPoint?.y === point?.y) { ++this.revealCount; return; }
    if (this.feedbackTimer >= 0) { clearTimeout(this.feedbackTimer); }
    this.revealSticker = id; this.revealSide = side; this.revealPoint = point; this.revealFromOwn=fromOwn; this.revealSource = fromOwn ? '你' : this.current?.peer?.nickname || '对方'; this.revealCount = 1; ++this.revealSerial;
    this.feedbackTimer = setTimeout(() => { this.feedbackTimer = -1; this.revealSticker = ''; this.revealSide = ''; this.revealCount = 0; }, this.motionAllowed() ? 3600 : 3100);
  }

  async logout(revoke: boolean = true): Promise<void> {
    this.blocks.reset();
    ++this.pushSyncEpoch;
    this.cloudPush?.update(null).catch(() => {});
    this.notificationsEnabled = false; this.pushStatus = '开启后接收好友消息提醒';
    if (this.pref) { this.pref.putSync('messageNotifications', false); }
    this.samePage.reset();
    let localRemoval: Promise<void> = Promise.resolve();
    if (this.pref) { try { this.pref.putSync('restoreSession', false); localRemoval = this.pref.flush().catch(() => {}); } catch (_) {} }
    let vaultFailed = false;
    try { this.sessionVault?.clear(); } catch (_) { vaultFailed = true; }
    this.sessionState = 'signed-out'; this.sessionError = ''; this.snapshotReady = false;
    this.pendingNotice = null; this.noticeGate.clear(); this.notifier?.clear();
    ++this.roomVerification;this.roomShield=false;this.onRoomPrivacy(false);this.roomEnds.clear();if(this.roomTimer>=0){clearTimeout(this.roomTimer);this.roomTimer=-1;}
    this.onChatSuspend(); this.onChatCleanup();
    this.clearFeedback();
    this.clearHistoryTarget();
    this.tab = '消息'; this.navigate('home'); this.current = null; this.reportPresence();
    // Start revocation with the old bearer, then synchronously remove local data.
    // A slow/offline logout response must not leave private pictures or pending
    // requests attached to the outgoing account.
    const revocation = revoke && !!this.api.token ? this.api.request<Ok>('/auth/logout', http.RequestMethod.POST, '{}').catch(() => {}) : Promise.resolve();
    ++this.authEpoch; ++this.viewEpoch;
    this.api.stop(); this.api.token = ''; this.api.clientId = util.generateRandomUUID();
    this.user = null; this.friends = []; this.incoming = []; this.outgoing = []; this.conversations = []; this.messages = [];
    ++this.chatMediaEpoch; ++this.chatSearchEpoch; ++this.chatPreferencesEpoch;
    this.chatPanel = ''; this.shareDraft = true; this.peerSharing = true; this.chatSearch = []; this.expressions = []; this.codewords = [];
    this.chatPreferences = { writerFont:'hand',writerInk:'purple',readerFont:'original',layout: 'paper', favoriteEmoji: [], recentEmoji: [], favoriteStickers: [], recentStickers: [], stickerPack: 'jelly' }; this.stickerDraft = ''; this.attachmentDrafts = []; this.replyDraft = null; this.latestOwn = null; this.latestPeer = null; this.contextMessages = [];
    this.onSocialSession(); this.referenceLabel = '';
    this.sentenceQueues.forEach((_queue: OutgoingSentence[],id: string) => { this.api.cancelScope('sentence:'+id); }); this.sentenceQueues.clear(); this.parkedDrafts.clear(); this.outgoingPreview = null; this.queuedCount = 0; this.editingSentence = false;
    this.clearUserSearch(); this.drafts.clear(); this.lastMessages.clear(); this.peerRevisions.clear(); this.animatedIds.clear(); this.revealEvents.clear(); this.placedSends.clear();this.placementRooms.clear(); this.placedBusy.clear(); this.placedErrors.clear(); this.placingSticker = false; this.placementError = '';
    this.historyRevisions.clear(); this.historyViewports.clear(); this.messageMutations.clear(); this.pendingSends.clear(); this.endedRooms.clear(); this.composing = false; this.sending = false;
    this.clearedSequences.clear(); this.clearVersions.clear(); this.listActionBusy.clear(); this.listActionKeys.clear(); ++this.listMutationEpoch;
    this.ownText = ''; this.ownSent = false; this.peerText = ''; this.starSide = ''; this.error = ''; this.notice = '';
    this.flushDraftTimer();
    if (vaultFailed) { this.notice = '已退出；安全存储清理未完成，自动恢复已关闭'; }
    await localRemoval;
    await revocation;
  }
  dispose(): void {
    this.samePage.reset();
    if(this.roomTimer>=0){clearTimeout(this.roomTimer);this.roomTimer=-1;}
    this.setForeground(false); this.api.stop(); this.flushDraftTimer();
    if(this.roomTimer>=0){clearTimeout(this.roomTimer);this.roomTimer=-1;}
    if (this.heartbeat >= 0) { clearInterval(this.heartbeat); this.heartbeat = -1; }
    if (this.starTimer >= 0) { clearTimeout(this.starTimer); this.starTimer = -1; }
    if (deviceInfo.sdkApiVersion >= 23) { try { accessibility.offAnimationReduceStateChange(this.reduceListener); } catch (_) {} }
  }
  async action(operation: () => Promise<void>): Promise<void> {
    const auth = this.authEpoch, nav = this.viewEpoch; ++this.activeActions; this.busy = true; this.error = ''; this.notice = '';
    try { await operation(); } catch (err) { if (auth === this.authEpoch && nav === this.viewEpoch) { this.error = (err as Error).message || '操作失败，请重试'; } }
    finally { --this.activeActions; this.busy = this.activeActions > 0; }
  }

  async socialRequest<T>(path: string, body: string = ''): Promise<T> {
    return this.api.request<T>(path, body ? http.RequestMethod.POST : http.RequestMethod.GET, body);
  }
  sessionRevision(): number { return this.authEpoch; }
  async socialBinary(path: string, content: ArrayBuffer | null = null): Promise<ArrayBuffer> { return this.api.binary(path, content); }
  private markRead(id: string): void { const version = (this.current?.id === id ? this.current.unreadVersion : this.conversations.find((item: Conversation) => item.id === id)?.unreadVersion) || 0; this.socialRequest<Ok>(`/social/conversations/${id}/read`, JSON.stringify({unreadVersion:version})).catch(() => {}); }
  async openReference(userId: string, reference: ReferenceLocator, label: string): Promise<void> {
    const epoch = this.authEpoch;
    await this.openFriend(userId);
    if (epoch !== this.authEpoch || !this.current || this.current.peer?.id !== userId) { return; }
    const state = this.draft(this.current.id);
    state.reference = reference; state.referenceLabel = label;
    if (!state.text || state.sent) { state.text = '关于这条分享，我想说：'; state.sent = false; state.status = '准备发送'; }
    this.renderOwn();
  }
  async acceptSamePage(invitationId: string): Promise<void> {
    const epoch = this.authEpoch, nav = this.viewEpoch;
    const id = await this.samePage.answer(invitationId,true);
    if (!id || epoch !== this.authEpoch || nav !== this.viewEpoch || !this.foreground || this.current?.type === 'room') { return; }
    await this.openSamePageConversation(id);
  }
  async openSamePageConversation(id: string): Promise<void> {
    if (!this.user || !this.foreground || this.current?.type === 'room') { return; }
    const epoch = this.authEpoch, nav = this.viewEpoch;
    try {
      const detail = await this.api.request<ConversationDetail>(`/conversations/${id}`);
      if (epoch !== this.authEpoch || nav !== this.viewEpoch || !this.user || !this.foreground || detail.conversation.type !== 'friend' || this.current?.type === 'room') { return; }
      await this.openConversation(detail.conversation);
    } catch (error) { if(epoch === this.authEpoch && nav === this.viewEpoch){this.samePage.error=(error as Error).message || '聊天暂时无法打开';} }
  }
  isActive(): boolean { return this.foreground && !!this.user; }
}

export const chat: ChatStore = new ChatStore();
