import {RoomRequest} from '../model/Models';
import { Paper } from '../model/PaperTheme';
import { SafetyPanel, AccountAccessPanel } from './SafetyPanel';
import { chat, ChatStore } from '../model/ChatStore';
import { KeyboardAvoidMode } from '@kit.ArkUI';
import { Conversation, User, FriendRequest, Message } from '../model/Models';
import { social, SocialStore } from '../model/SocialStore';
import { ProfilePanel, SecureImage } from './ProfilePanel';
import { AccountSecurityPanel } from './AccountSecurity';
import { SettingsPanel, settingsPageTitle } from './SettingsPanel';
import { ConversationRows, ContactRows } from './HomeLists';
import { startup, StartupState } from '../model/StartupState';
import { TypairSplash } from './TypairSplash';
import { TypairAuth } from './TypairAuth';
import { HistoryMessages } from './HistoryMessages';
import { HistorySearch } from './HistorySearch';
import { ChatPanel, ChatPresenceAvatar } from './ChatPanel';
import { ChatGallery } from './ChatMessage';
import { chatMedia } from '../model/ChatMediaStore';
import { chatVoice } from '../network/ChatVoice';
import { swipeDirection, homeSwipeTarget } from '../model/ChatNavigation';
import { appKeyboard, KeyboardState } from '../model/KeyboardState';
import { pasteboard } from '@kit.BasicServicesKit';
import { SamePagePanel } from './SamePagePanel';
import { LegalStore, legal } from '../model/LegalStore';
import { LegalReader, ConsentPrompt } from './LegalPages';
import { ServiceEndpoint } from '../network/ServiceEndpoint';

const PURPLE: string = Paper.purple;
const INK: string = Paper.ink;
const MUTED: string = Paper.muted;
const PAPER: string = Paper.canvas;

@Entry
@Component
struct Index {
  @State vm: ChatStore = chat;
  @State hub: SocialStore = social;
  @State launch: StartupState = startup;
  @State keyboard: KeyboardState = appKeyboard;
  @State policy:LegalStore=legal;
  @State private servicesStarted: boolean = false;
  @State private consentSaving: boolean = false;
  private pendingConsent: (() => void) | null = null;
  @State register: boolean = false;
  @State private authHomeOpacity: number = 1;
  @State private authHomeOffset: number = 0;
  private authHomePending: boolean = false;
  @State query: string = '';
  @State contactQuery: string = '';
  @State historySearchOpen: boolean = false;
  @State modal: string = '';
  @State field: string = '';
  @State roomAlias: string = '';
  @State server: string = '';
  @State profileName: string = '';
  @State profileAvatar: string = '';
  @State animations: boolean = true;
  @State private profileOffset: number = 0;
  private profileFromLeft: boolean = false;
  private paths: NavPathStack = new NavPathStack();
  private swipeX: number = 0;
  private swipeY: number = 0;
  private swipeWidth: number = 360;
  private swipeOriginX: number = 0;
  private swipeTime: number = 0;
  private swipePage: string = '';
  private swipeId: string = '';
  private swipeBlocked: boolean = true;
  private homeTouchTimestamp: number = -1;
  private homeRowTimestamp: number = -2;
  private homeInputTimestamp: number = -3;
  private homeRowOpen: boolean = false;
  private homeFromRow: boolean = false;
  private homeTab: string = '';
  private beginHomeSwipe(event: GestureEvent): void {
    const finger = event.fingerList.find((item: FingerInfo) => !!item);
    this.swipePage=this.vm.page;this.homeTab=this.vm.tab;this.swipeTime=Date.now();
    this.swipeX=(finger?.globalX || 0)-event.offsetX;this.swipeY=(finger?.globalY || 0)-event.offsetY;
    this.homeFromRow=this.homeRowTimestamp === this.homeTouchTimestamp;
    this.swipeBlocked=!finger || this.homeInputTimestamp === this.homeTouchTimestamp;
  }
  private endHomeSwipe(event: GestureEvent): void {
    const direction=swipeDirection({dx:event.offsetX,dy:event.offsetY,startX:this.swipeX-this.swipeOriginX,width:this.swipeWidth,duration:Date.now()-this.swipeTime,fingers:event.fingerList.filter((item: FingerInfo) => !!item).length,
      blocked:this.swipeBlocked || this.swipePage !== 'home' || this.vm.page !== 'home' || this.homeTab !== this.vm.tab || !!this.modal || this.launch.visible || !this.vm.user});
    const target=homeSwipeTarget(direction,this.homeTab,this.homeFromRow,this.homeFromRow && this.homeRowOpen);
    this.swipeBlocked=true;
    if(target === 'profile' && this.vm.user) {this.hub.openProfile(this.vm.user.id);} else if(target) {this.selectTab(target);}
  }
  private beginChatSwipe(event: GestureEvent): void {
    const finger = event.fingerList.find((item: FingerInfo) => !!item);
    this.swipePage = this.vm.page; this.swipeId = this.vm.current?.id || ''; this.swipeTime = Date.now();
    this.swipeX = (finger?.globalX || 0) - event.offsetX; this.swipeY = (finger?.globalY || 0) - event.offsetY;
    this.swipeBlocked = !finger || !this.vm.onChatSwipeAllowed(this.swipeX, this.swipeY);
  }
  private endChatSwipe(event: GestureEvent): void {
    const direction = swipeDirection({dx:event.offsetX,dy:event.offsetY,startX:this.swipeX-this.swipeOriginX,width:this.swipeWidth,duration:Date.now()-this.swipeTime,fingers:event.fingerList.filter((item: FingerInfo) => !!item).length,
      blocked:this.swipeBlocked || this.swipePage !== this.vm.page || this.swipeId !== this.vm.current?.id || !!this.modal || !!chatMedia.ids.length || this.vm.composing || this.historySearchOpen || !['live','history'].includes(this.vm.page)});
    if (direction) { this.vm.action(async () => { await this.vm.swipeConversation(direction); }); }
    this.swipeBlocked = true;
  }
  private peerStatus(): string {
    if (!this.vm.connected) { return '正在重新连接'; }
    if (!this.vm.current?.peer) { return '等待朋友加入'; }
    if (this.vm.bothPresent) {
      if (this.vm.challengeOpen || this.vm.peerChallengeVisit) { return '此刻都在'; }
      return this.vm.peerSharing ? '此刻都在 · 正在与你聊天' : '此刻都在 · 私密起草';
    }
    if (this.vm.current.peerOnline === true) { return this.vm.current.peer?.presence === 'dnd' ? '勿扰' : '在线'; }
    return this.vm.current.peerOnline === false ? '暂未在线' : '对方暂未在本页';
  }
  private syncNavigation(page: string): void {
    const names = this.paths.getAllPathName();
    if (page === 'home') { if (names.length) { this.paths.clear(this.vm.motionAllowed()); } return; }
    if (names[names.length - 1] === page) { return; }
    if (names.includes(page)) { this.paths.popToName(page, this.vm.motionAllowed()); }
    else {
      if (page === 'social') { this.profileFromLeft = names.length === 0 && this.hub.isOwnProfile(); this.profileOffset = this.profileFromLeft && this.vm.motionAllowed() ? -Math.max(1, this.swipeWidth) : 0; }
      this.paths.pushPath({ name: page }, this.vm.motionAllowed());
    }
  }
  private profileTransition(from: NavContentInfo, to: NavContentInfo, operation: NavigationOperation): NavigationAnimatedTransition | undefined {
    if (!this.profileFromLeft || !this.vm.motionAllowed()) { return undefined; }
    const opening = to.name === 'social' && operation === NavigationOperation.PUSH;
    const closing = from.name === 'social' && !to.name && operation === NavigationOperation.POP;
    if (!opening && !closing) { return undefined; }
    return {
      timeout: 500,
      transition: (proxy: NavigationTransitionProxy) => {
        this.getUIContext().animateTo({ duration: 240, curve: Curve.EaseOut, onFinish: () => { proxy.finishTransition(); } }, () => { this.profileOffset = opening ? 0 : -Math.max(1, this.swipeWidth); });
      },
      onTransitionEnd: () => { this.profileOffset = 0; if (closing) { this.profileFromLeft = false; } }
    };
  }
  private closeProfile(): void { this.hub.cancelView(); this.vm.navigate('home'); }


  aboutToAppear(): void {
    this.vm.onPageChange = (page: string) => { if(page!=='history') {this.historySearchOpen=false;}this.syncNavigation(page); if (page === 'social' && !this.hub.loading) { this.hub.refresh(); } };
    this.vm.onRoomExitRequested=()=>{this.modal='end';};
    this.vm.onChatCleanup = () => { chatVoice.cancel(); chatMedia.clear(); };
    this.getUIContext().setKeyboardAvoidMode(KeyboardAvoidMode.RESIZE);
    this.initializeApplication();
  }
  aboutToDisappear(): void { this.launch.suspend(); }

  private initializeApplication(): void {
    if (this.launch.ready || this.launch.initializing) { return; }
    this.launch.initializing = true;
    this.launch.error = '';
    // Initialization runs behind the launch presentation, never after it.
    try {this.getUIContext().getFont().registerFont({familyName:'TypairHand',familySrc:$rawfile('fonts/typair-hand.ttf')});this.getUIContext().getFont().registerFont({familyName:'TypairBook',familySrc:$rawfile('fonts/typair-book.ttf')});} catch (_) {}
    this.policy.initialize(this.vm.context).then(async()=>{
      this.register = !this.policy.acceptedAt;
      if (this.policy.accepted) { await this.startServices(true); }
    }).then(() => {
      this.launch.ready = true;
      this.launch.initializing = false;
    }).catch((error: Error) => {
      this.launch.error = error.message || '启动暂时遇到问题，请重试';
      this.launch.initializing = false;
    });
  }
  private async startServices(restore: boolean): Promise<void> {
    if (this.servicesStarted) { return; }
    this.vm.onPrivacyReady();
    await this.vm.initialize(restore);
    this.hub.initialize();
    this.servicesStarted = true;
  }
  private requireConsent(registering: boolean, resume: () => void): void {
    if (this.modal) { return; }
    if (this.policy.accepted && this.servicesStarted && !registering) { resume(); return; }
    this.getUIContext().getFocusController().clearFocus();
    this.policy.resetSelection();
    this.pendingConsent = resume;
    this.modal = 'consent';
  }
  private async acceptPolicy(): Promise<void> {
    if (this.consentSaving || !this.pendingConsent) { return; }
    this.consentSaving = true;
    try {
      if (!await this.policy.accept()) { return; }
      await this.startServices(false);
    } catch (error) {
      this.policy.error = (error as Error).message || '启动暂时遇到问题，请重试';
      return;
    } finally { this.consentSaving = false; }
    const resume = this.pendingConsent;
    this.closeDialog();
    resume?.();
  }
  private closeDialog(): void {
    if (this.modal === 'consent') {
      if (this.consentSaving) { return; }
      this.pendingConsent = null;
      this.policy.resetSelection();
    }
    if (this.modal === 'rooms' || this.modal === 'create-room') { this.vm.cancelNavigation(); }
    this.modal = '';
  }
  onBackPress(): boolean {
    if(this.vm.safety.panel){if(this.vm.safety.page!=='home'){this.vm.safety.page='home';}else{this.vm.safety.panel=false;}return true;}
    if(this.policy.document){this.policy.document='';return true;}
    if (this.vm.samePage.panel) { this.vm.samePage.panel=false; return true; }
    if (this.launch.visible) { return true; }
    if (chatMedia.ids.length) { chatMedia.close(); return true; }
    if (this.modal) { this.closeDialog(); return true; }
    if (this.hub.viewerIds.length) { this.hub.closeMedia(); return true; }
    if (this.vm.page === 'live' && this.vm.onChatBack()) { return true; }
    if (!this.vm.user && this.register) {
      if (!this.vm.busy) { this.register = false; this.vm.error = ''; this.vm.notice = ''; }
      return true;
    }
    if (this.vm.page === 'history') { if(this.historySearchOpen) {this.historySearchOpen=false;} else {this.vm.returnLive();}return true; }
    if (this.vm.page === 'live') { this.vm.leaveConversation(); return true; }
    if (settingsPageTitle(this.vm.page)) {
      const names = this.paths.getAllPathName();
      this.vm.navigate(names[names.length - 2] || 'home');
      return true;
    }
    if (this.vm.page === 'social') {
      if (this.hub.onBack()) { return true; }
      this.closeProfile();
      return true;
    }
    return false;
  }

  private title(conversation: Conversation): string {
    return conversation.peer?.nickname || (conversation.type === 'room' ? '等待另一位朋友' : conversation.title);
  }
  private motionMs(duration: number): number { return this.vm.motionAllowed() ? duration : 0; }
  private time(value: string): string {
    const date = new Date(value);
    return `${date.getMonth() + 1}/${date.getDate()} ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
  }
  private listTime(value: string): string {
    const date = new Date(value); const today = new Date();
    if (date.toDateString() === today.toDateString()) { return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`; }
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }
  private messagePreview(message: Message | null): string {
    if (!message) { return ''; }
    return message.text || (message.kind === 'sticker' ? '[贴纸]' : message.kind === 'image' ? `[图片${message.media && message.media.length > 1 ? ' ' + message.media.length + '张' : ''}]` : message.kind === 'voice' ? '[语音]' : '');
  }
  private selectTab(tab: string): void {
    if (!['消息','联系人','设置'].includes(tab) || tab === this.vm.tab) { return; }
    this.vm.cancelNavigation(); this.hub.cancelView();
    this.vm.tab = tab; this.vm.error = ''; this.vm.notice = '';
  }

  @Builder
  avatar(value: string, size: number = 48) {
    Text(value || '◌').fontSize(size * 0.43).fontWeight(FontWeight.Medium).fontColor(PURPLE)
      .width(size).height(size).textAlign(TextAlign.Center).backgroundColor('#EEEAFB').borderRadius(size * 0.32)
  }
  @Builder
  smallButton(label: string, action: () => void, filled: boolean = false) {
    Button(label).fontSize(13).fontWeight(FontWeight.Medium).height(36).padding({ left: 14, right: 14 })
      .backgroundColor(filled ? PURPLE : '#F0EDFC').fontColor(filled ? Color.White : PURPLE).borderRadius(12)
      .enabled(!this.vm.busy).onClick(action)
  }
  @Builder
  paperAction(label: string, action: () => void) {
    Button(label).fontSize(13).fontWeight(FontWeight.Medium).height(44).padding({ left: 20, right: 20 })
      .backgroundColor('#EFEDF2').fontColor('#51495F').border({ width: 0.5, color: '#DDD7E5' }).borderRadius(10)
      .enabled(!this.vm.busy).onClick(action)
  }
  @Builder
  feedback(showNotice: boolean = true) {
    if (this.vm.error) {
      Row({ space: 8 }) {
        Text(this.vm.error).fontSize(13).fontColor('#AA465B').layoutWeight(1)
        Text('×').fontSize(20).fontColor('#AA465B').padding(5).onClick(() => { this.vm.error = ''; })
      }.padding(12).backgroundColor('#FFF0F3').borderRadius(12).margin({ left: 20, right: 20, top: 8, bottom: 4 })
    }
    if (showNotice && this.vm.notice) {
      Text(this.vm.notice).fontSize(13).fontColor(PURPLE).width('90%').padding(12).backgroundColor('#F0EDFC').borderRadius(12).margin({ top: 6, bottom: 6 })
        .onClick(() => { this.vm.notice = ''; })
    }
    if (this.vm.busy) { Progress({ value: 30, total: 100, type: ProgressType.Linear }).width('90%').height(3).color(PURPLE) }
  }

  @Builder
  loginPage() {
    TypairAuth({ vm: this.vm, register: $register, servicesReady: this.servicesStarted && this.policy.accepted,
      onConsentRequired: (registering: boolean, resume: () => void) => { this.requireConsent(registering, resume); },
      onEntering: () => { this.authHomePending = true; this.authHomeOpacity = 0; this.authHomeOffset = 6; },
      onConnection: () => { this.requireConsent(false, () => { this.server = this.vm.baseURL; this.modal = 'server'; }); } })
  }

  private addFriend(): void { this.field = ''; this.vm.searchResults = []; this.modal = 'friends'; }
  private async copyMyID(): Promise<void> {
    const id = this.vm.user?.username;
    if (!id) { return; }
    await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, id));
    this.vm.notice = 'Typair ID 已复制，让朋友在「添加好友」中搜索这个账号';
  }
  @Builder
  emptyListHint(message: string) {
    Column() {
      Text(message).fontSize(12).fontWeight(FontWeight.Normal).fontColor('#8F849A').lineHeight(20).textAlign(TextAlign.Center).width('100%').padding({left:12,right:12}).margin({top:24})
      Blank()
    }.width('100%').layoutWeight(1)
  }
  @Builder
  listRecovery() {
    Column({ space: 14 }) {
      Text('正在整理你的消息…').fontSize(14).fontColor(MUTED)
      this.smallButton('重新加载', () => { this.vm.action(async () => { await this.vm.refresh(); }); })
    }.width('100%').padding({ top: 42 })
  }
  @Builder
  sessionRecovery() {
    Column({ space: 20 }) {
      Image($r('app.media.typair_wordmark')).width(58).height(21).objectFit(ImageFit.Contain).alignSelf(ItemAlign.Start)
      Blank()
      Text(this.vm.sessionState === 'checking' ? '正在回到同一页' : '暂时没有连上').fontSize(23).fontColor(INK)
      Text(this.vm.sessionState === 'checking' ? '正在恢复你的登录…' : this.vm.sessionError).fontSize(14).fontColor(MUTED).lineHeight(24).textAlign(TextAlign.Center)
      if (this.vm.sessionState === 'checking') { LoadingProgress().width(24).height(24).color(PURPLE) }
      else {
        this.paperAction('重新连接', () => { this.vm.restoreSession(); })
        this.smallButton('更换服务器', () => { this.server = this.vm.baseURL; this.modal = 'server'; })
        Button('使用其他账号').height(44).fontSize(13).fontColor(MUTED).backgroundColor(Color.Transparent).onClick(() => { this.vm.logout(); })
      }
      Blank()
    }.width('100%').height('100%').padding({ left: 28, right: 28, top: 12, bottom: 32 }).backgroundColor(Paper.canvas)
  }

  private revealAuthHome(): void {
    if (!this.authHomePending) { return; }
    this.authHomePending = false;
    this.getUIContext().animateTo({ duration: this.motionMs(220), curve: Curve.EaseOut }, () => {
      this.authHomeOpacity = 1; this.authHomeOffset = 0;
    });
  }

  @Builder
  homeHeader() {
    Row({ space: 8 }) {
      Column({ space: 5 }) {
        Image($r('app.media.typair_wordmark')).width(58).height(21).objectFit(ImageFit.Contain)
        Text(this.vm.tab).fontSize(26).fontWeight(FontWeight.Medium).fontColor(INK).letterSpacing(1).maxLines(1)
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Button({ type: ButtonType.Circle }) {
        Stack({ alignContent: Alignment.BottomEnd }) {
          SecureImage({ mediaId: this.vm.user?.avatarMediaId || '', epoch: this.hub.mediaEpoch, widthValue: 36, heightValue: 36, radius: 18, fallback: this.vm.user?.avatar || '◌' })
          if (this.vm.presenceMode() !== 'invisible') { Column().width(9).height(9).backgroundColor(this.vm.connected ? this.vm.presenceMode() === 'dnd' ? '#B56C78' : '#3E927C' : MUTED).borderRadius(5).border({width:2,color:Paper.canvas}) }
        }.width(36).height(36)
      }.width(44).height(44).backgroundColor(Color.Transparent)
        .accessibilityText('打开我的个人主页，' + (this.vm.connected ? this.vm.presenceMode() === 'invisible' ? '隐身' : this.vm.presenceMode() === 'dnd' ? '勿扰' : '在线' : '连接中'))
        .onClick(() => { if (this.vm.user) { this.hub.openProfile(this.vm.user.id); } })
      if (this.vm.tab !== '设置') { Button({ type: ButtonType.Circle }) {
        Image($r('app.media.typair_ui_plus')).width(23).height(23).fillColor(INK)
      }.width(44).height(44).backgroundColor(Color.Transparent).enabled(!this.vm.busy).accessibilityText('更多操作')
        .bindMenu([
          { value: '创建双人房间', icon: $r('app.media.typair_ui_room_add'), action: () => {this.roomAlias='';this.modal='create-room';} },
          { value: '搜索房间', icon: $r('app.media.typair_ui_search'), action: () => { this.field = '';this.roomAlias=''; this.modal = 'rooms'; } },
          { value: '添加好友', icon: $r('app.media.typair_ui_person_add'), action: () => { this.addFriend(); } }
        ], { placement: Placement.BottomRight, enableArrow: true, backgroundColor: Paper.card,
          transition: TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: -4 })).animation({ duration: this.motionMs(140), curve: Curve.EaseOut }) }) }
    }.width('100%').padding({ left: 22, right: 22, top: 12, bottom: 14 }).backgroundColor(Paper.canvas)
  }

  @Builder
  conversationList() {
    Row({ space: 8 }) {
      Image($r('app.media.typair_ui_search')).width(18).height(18).opacity(0.45)
      TextInput({ placeholder: '搜索', text: this.query }).height(40).layoutWeight(1).backgroundColor(Color.Transparent).padding(0).fontSize(14).enterKeyType(EnterKeyType.Search)
        .onTouch((event: TouchEvent) => {if(event.type === TouchType.Down) {this.homeInputTimestamp=event.timestamp;}})
        .accessibilityText('搜索联系人、会话和正式消息')
        .onChange((value: string) => { this.query = value; }).onSubmit(() => { if (this.query.trim()) { this.hub.runSearch(this.query); } })
    }.height(44).width('100%').padding(0).backgroundColor(Color.Transparent).border({width:{bottom:0.5},color:Paper.line}).margin({bottom:12})
    if (this.query.trim()) { this.smallButton('搜索全部正式内容', () => { this.hub.runSearch(this.query); }) }
    if (!this.vm.snapshotReady) { this.listRecovery() }
    else if (!this.vm.conversations.length && !this.query.trim()) { this.emptyListHint('点击右上角 ＋，开始聊天') }
    else { ConversationRows({ vm: this.vm, hub: this.hub, items: this.vm.conversations, query: this.query, active: this.vm.page === 'home' && this.vm.tab === '消息', onRowTouch: (timestamp: number, open: boolean) => {this.homeRowTimestamp=timestamp;this.homeRowOpen=open;} }) }
  }

  @Builder
  friendsList() {
    Row({space:8}) {
      Image($r('app.media.typair_ui_search')).width(18).height(18).opacity(0.45)
      TextInput({ placeholder: '搜索昵称或账号', text: this.contactQuery }).height(40).layoutWeight(1).backgroundColor(Color.Transparent).padding(0).fontSize(14).onChange((value: string) => { this.contactQuery = value; })
      .onTouch((event: TouchEvent) => {if(event.type === TouchType.Down) {this.homeInputTimestamp=event.timestamp;}})
    }.height(44).width('100%').padding(0).backgroundColor(Color.Transparent).border({width:{bottom:0.5},color:Paper.line}).margin({bottom:12})
    Button({ type: ButtonType.Normal }) {
      Row({ space: 9 }) {
        Image($r('app.media.typair_ui_contacts')).width(18).height(18).fillColor(MUTED)
        Text('好友申请').fontSize(14).fontColor(INK).layoutWeight(1)
        if (this.vm.incoming.length) { Text(`${this.vm.incoming.length} 条待处理`).fontSize(12).fontColor(PURPLE) }
        Image($r('app.media.typair_ui_chevron')).width(16).height(16).opacity(0.65)
      }.width('100%')
    }.width('100%').height(44).padding(0).backgroundColor(Color.Transparent)
      .border({ width: { bottom: 0.5 }, color: Paper.line })
      .accessibilityText('好友申请' + (this.vm.incoming.length ? `，${this.vm.incoming.length} 条待处理` : ''))
      .onClick(() => { this.modal = 'requests'; })
    if (!this.vm.snapshotReady) { this.listRecovery() }
    else if (!this.vm.friends.length && !this.contactQuery.trim()) { this.emptyListHint('去找找你的朋友吧。') }
    else { ContactRows({ vm: this.vm, hub: this.hub, items: this.vm.friends, query: this.contactQuery }) }
  }

  @Builder
  profilePage() {
    Scroll() {
      Column({ space: 18 }) {
        this.avatar(this.vm.user?.avatar || '◌', 76)
        Text(this.vm.user?.nickname || '').fontSize(24).fontWeight(FontWeight.Bold).fontColor(INK)
        Text(`Typair ID：${this.vm.user?.username || ''}`).fontSize(13).fontColor(MUTED)
        Column({ space: 14 }) {
          Text('个人资料').fontSize(15).fontWeight(FontWeight.Medium).fontColor(INK).width('100%')
          TextInput({ placeholder: '昵称', text: this.profileName }).maxLength(32).height(46).backgroundColor(Paper.field).onChange((value: string) => { this.profileName = value; })
          TextInput({ placeholder: '头像文字或 Emoji', text: this.profileAvatar }).maxLength(8).height(46).backgroundColor(Paper.field).onChange((value: string) => { this.profileAvatar = value; })
          Row() {
            Column({ space: 4 }) {
              Text('发送星星动效').fontSize(14).fontColor(INK)
              Text(this.vm.reducedMotion ? '设备减少动态效果已开启，操作使用静态确认' : '也控制菜单、弹层、图片与轻回应的过渡').fontSize(11).fontColor(MUTED)
            }.alignItems(HorizontalAlign.Start).layoutWeight(1)
            Toggle({ type: ToggleType.Switch, isOn: this.animations }).selectedColor(PURPLE).onChange((value: boolean) => { this.animations = value; })
          }.width('100%')
          Button('保存资料').width('100%').height(44).backgroundColor(PURPLE).fontColor(Color.White).onClick(() => { this.vm.action(async () => { await this.vm.saveProfile(this.profileName, this.profileAvatar, this.animations); }); })
        }.padding(18).borderRadius(20).backgroundColor(Paper.card).width('100%')
        Text(`连接到 ${this.vm.baseURL}`).fontSize(12).fontColor(MUTED).width('100%')
        this.smallButton('更换服务器', () => { this.server = this.vm.baseURL; this.modal = 'server'; })
        Button('退出登录').width('100%').height(46).backgroundColor('#F4EDF6').fontColor('#A85871').onClick(() => { this.vm.action(async () => { await this.vm.logout(); }); })
        Text('Typair 0.2.18 · 本地开发体验').fontSize(11).fontColor(MUTED)
      }.width('100%').padding({ left: 24, right: 24, top: 12, bottom: 24 })
    }.layoutWeight(1).scrollBar(BarState.Off)
  }

  @Builder
  homePage() {
    Column() {
    this.homeHeader()
    Column() {
      this.feedback(this.vm.tab !== '设置')
      Stack() {
        Column() { this.conversationList() }.width('100%').height('100%').padding({left:22,right:22}).visibility(this.vm.tab === '消息' ? Visibility.Visible : Visibility.Hidden)
        Column() { this.friendsList() }.width('100%').height('100%').padding({left:22,right:22}).visibility(this.vm.tab === '联系人' ? Visibility.Visible : Visibility.Hidden)
        SettingsPanel({vm:this.vm,hub:this.hub,onNavigate:(target:string) => { this.vm.navigate(target); }})
          .visibility(this.vm.tab === '设置' ? Visibility.Visible : Visibility.Hidden)
      }.width('100%').layoutWeight(1)
      
    }.width('100%').layoutWeight(1).backgroundColor(Paper.canvas).clip(true)
      .opacity(this.authHomeOpacity).translate({ y: this.authHomeOffset })
    if(this.keyboard.height<=0) {Row() {
      ForEach(['消息', '联系人', '设置'], (tab: string) => {
        Column({ space: 5 }) {
          if (tab === '联系人') {
            Badge({ count: this.vm.incoming.length, maxCount: 99,
              style: { badgeColor: PURPLE, badgeSize: 16, fontSize: 10, borderColor: Paper.canvas, borderWidth: 1 } }) {
              Image($r('app.media.typair_ui_contacts')).width(21).height(21).fillColor(this.vm.tab === tab ? PURPLE : MUTED)
            }.accessibilityLevel('no-hide-descendants')
          } else {
            Image(tab === '消息' ? $r('app.media.typair_ui_message') : $r('app.media.typair_ui_settings'))
              .width(21).height(21).fillColor(this.vm.tab === tab ? PURPLE : MUTED)
          }
          Text(tab).fontSize(11).fontColor(this.vm.tab === tab ? PURPLE : MUTED)
          Blank().width(14).height(2).borderRadius(2).backgroundColor(this.vm.tab === tab ? PURPLE : Color.Transparent)
        }.layoutWeight(1).padding({ top: 10, bottom: 8 })
          .accessibilityText(tab + (this.vm.tab === tab ? '，已选择' : '') +
            (tab === '联系人' && this.vm.incoming.length ? `，${this.vm.incoming.length} 条待处理的好友申请` : ''))
          .backgroundColor(Paper.canvas).onClick(() => { this.selectTab(tab); })
      })
    }.width('100%').backgroundColor(Paper.canvas).border({ width: { top: 0.5 }, color: Paper.line })}
    }.width('100%').height('100%')
      .onAppear(() => { this.revealAuthHome(); })
      .onAreaChange((_old: Area, area: Area) => {this.swipeWidth=Number(area.width);this.swipeOriginX=Number(area.globalPosition.x);})
      .onTouch((event: TouchEvent) => {if(event.type === TouchType.Down) {this.homeTouchTimestamp=event.timestamp;}})
      .parallelGesture(PanGesture({direction:PanDirection.Horizontal,distance:18}).onActionStart((event: GestureEvent) => {this.beginHomeSwipe(event);}).onActionEnd((event: GestureEvent) => {this.endHomeSwipe(event);}).onActionCancel(() => {this.swipeBlocked=true;}))
  }

  @Builder
  chatHeader(history: boolean) {
    Column() {
      Stack({alignContent:Alignment.Center}) {
        Row({space:9}) {
          ChatPresenceAvatar({vm:this.vm,present:this.vm.bothPresent})
          Column({space:4}) {
            Text(this.vm.current ? this.title(this.vm.current) : '').fontSize(18).fontWeight(FontWeight.Medium).fontColor(INK).maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis})
            Text(history ? this.vm.current?.type==='room'?'本次内容 · 退出后清除':'聊天记录' : this.vm.current?.admission==='pending'?'等待房主确认':this.peerStatus()).fontSize(10).fontColor(!history && (this.vm.bothPresent || this.vm.current?.peerOnline) ? '#66A38D' : MUTED).maxLines(1)
          }.alignItems(HorizontalAlign.Start).constraintSize({maxWidth:'66%'})
        }.width('100%').padding({ left: !history && this.vm.current?.type === 'friend' ? 88 : 48,
          right: !history && this.vm.current?.type === 'friend' ? 88 : 48 }).justifyContent(FlexAlign.Center)
        Row() {
          if(this.vm.current?.type==='room'){Button('退出').fontSize(13).width(48).height(44).backgroundColor(Color.Transparent).fontColor(PURPLE).onClick(()=>{this.modal='end';})}
          Blank()
          if(history) {
            Button() {Image($r('app.media.typair_ui_search')).width(22).height(22).fillColor(INK)}.width(44).height(44).backgroundColor(Color.Transparent).accessibilityText('搜索聊天记录').onClick(() => {this.historySearchOpen=!this.historySearchOpen;})
          } else if (this.vm.current && this.vm.current.admission !== 'pending') {
            if (this.vm.current.type === 'friend') {
              Button() { Image($r('app.media.typair_ui_person_add')).width(22).height(22).accessibilityLevel('no') }
                .id('chat-invite').width(44).height(44).padding(0).backgroundColor(Color.Transparent)
                .accessibilityText('邀请来同页坐一会儿').onClick(() => {
                  const conversation = this.vm.current;
                  if (conversation?.type === 'friend') { this.vm.samePage.invite(conversation.id); }
                })
            }
            Button() { Image($r('app.media.typair_ui_chat_history')).width(22).height(22).accessibilityLevel('no') }
              .id('chat-history').width(44).height(44).padding(0).backgroundColor(Color.Transparent)
              .accessibilityText(this.vm.current.type === 'room' ? '本次内容' : '聊天记录').onClick(() => {
                this.vm.onChatSuspend();
                this.vm.action(async () => { await this.vm.showHistory(); });
              })
          }
        }.width('100%')
      }.width('100%').height(52)
    }.width('100%').padding({left:14,right:14,top:6,bottom:4}).backgroundColor(history ? PAPER : Paper.canvas)
  }

  @Builder
  livePage() {
    this.chatHeader(false)
    if(this.vm.current?.admission==='pending') {
      Column({space:18}) {Text('等待房主确认').fontSize(20).fontColor(INK);Text('通过确认后，才会展示本次内容。申请在60秒后到期。').fontSize(13).fontColor(MUTED).textAlign(TextAlign.Center);this.smallButton('取消加入',()=>{this.modal='end';},false)}.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center).padding(24)
    } else {
      if (this.vm.current?.type === 'room') {
        Button('本次交流临时保留，退出后清除。').fontSize(10).fontColor(MUTED).width('100%').height(24)
          .backgroundColor(Color.Transparent).accessibilityText('房间与隐私，本次交流临时保留，退出后清除').onClick(() => { this.modal='room-privacy'; })
        if(this.vm.current?.inviteCode) {Row(){Text(`邀请码 ${this.vm.current.inviteCode}`).fontSize(13).fontColor(PURPLE).layoutWeight(1);Text('等待来访者').fontSize(11).fontColor(MUTED)}.width('90%').padding(7)}
        ForEach(this.vm.current?.requests||[],(request:RoomRequest)=>{Row({space:6}){Text(`${request.nickname} 希望加入`).fontSize(12).fontColor(INK).layoutWeight(1);Button('拒绝').fontSize(12).height(34).backgroundColor(Color.Transparent).fontColor(MUTED).onClick(()=>{this.vm.action(async()=>{await this.vm.answerRoomRequest(request.id,false);});});Button('允许加入').fontSize(12).height(34).backgroundColor('#EEE6F1').fontColor(PURPLE).onClick(()=>{this.vm.action(async()=>{await this.vm.answerRoomRequest(request.id,true);});})}.width('92%').padding(5)},(request:RoomRequest)=>request.id)
      }
      ChatPanel({ vm: this.vm, keyboardHeight:this.keyboard.height,sentRevision:this.vm.sentSerial,peerRevision: `${this.vm.latestPeer?.id || ''}:${this.vm.peerText}` })
    }
  }

  @Builder
  historyPage() {
    this.chatHeader(true)
    Stack({alignContent:Alignment.Top}) {
      if(this.historySearchOpen) {HistorySearch({vm:this.vm,onClose:() => {this.historySearchOpen=false;}}).height('100%')} else {
      HistoryMessages({ vm: this.vm, positionRevision: this.vm.historyPosition, items: this.vm.messages }).height('100%')
      }
      Column() {this.feedback()}.width('100%')
    }.width('100%').layoutWeight(1)
    if (this.vm.historyFromSearch || this.vm.current?.status === 'ended') {
      Text(this.vm.historyFromSearch ? '已定位搜索命中 · 返回可继续查看搜索结果' : '已结束的房间保留只读记录').fontSize(11).fontColor(MUTED).padding(16)
    }
  }

  @Builder
  addFriendDialog() {
    Text('我的 Typair ID：' + (this.vm.user?.username || '')).fontSize(12).fontColor(MUTED).width('100%')
    this.smallButton('复制我的 ID', () => { this.vm.action(async () => { await this.copyMyID(); }); })
    TextInput({ placeholder: '搜索昵称或 Typair ID', text: this.field }).height(44).onChange((value: string) => { this.field = value; })
    this.smallButton('查找用户', () => { this.vm.action(async () => { await this.vm.findUsers(this.field); }); }, true)
    ForEach(this.vm.searchResults, (user: User) => {
      Row({ space: 10 }) {
        this.avatar(user.avatar, 34)
        Column({ space: 4 }) { Text(user.nickname).fontSize(14).fontColor(INK); Text(user.username).fontSize(11).fontColor(MUTED) }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        this.smallButton(this.vm.friends.some((friend: User) => friend.id === user.id) ? '去聊天' : this.vm.outgoing.some((request: FriendRequest) => request.to.id === user.id) ? '等待回应' : '申请', () => {
          this.vm.action(async () => {
            if (this.vm.friends.some((friend: User) => friend.id === user.id)) { await this.vm.openFriend(user.id); this.modal = ''; }
            else if (!this.vm.outgoing.some((request: FriendRequest) => request.to.id === user.id)) { await this.vm.requestFriend(user.id); }
          });
        })
      }.width('100%')
    }, (user: User) => user.id)
  }

  @Builder
  friendRequestsDialog() {
    Text('收到的申请').fontSize(13).fontColor(MUTED).width('100%').margin({ top: 8 })
    ForEach(this.vm.incoming, (request: FriendRequest) => {
      Row({ space: 6 }) {
        Text(request.from.nickname).fontSize(14).fontColor(INK).layoutWeight(1)
        this.smallButton('忽略', () => { this.vm.action(async () => { await this.vm.answerRequest(request.id, false); }); })
        this.smallButton('接受', () => { this.vm.action(async () => { await this.vm.answerRequest(request.id, true); }); }, true)
      }.width('100%')
    }, (request: FriendRequest) => request.id)
    if (!this.vm.incoming.length) { Text('暂时没有新的申请').fontSize(12).fontColor(MUTED) }
    if (this.vm.outgoing.length) {
      Text('我发出的申请').fontSize(13).fontColor(MUTED).width('100%')
      ForEach(this.vm.outgoing, (request: FriendRequest) => { Text(`${request.to.nickname} · 等待回应`).fontSize(12).fontColor(MUTED).width('100%') }, (request: FriendRequest) => request.id)
    }
  }

  @Builder
  modalContent() {
    Row() {
      Text(this.modal==='room-privacy'?'隐私与记录':this.modal === 'friends' ? '添加好友' : this.modal === 'requests' ? '好友申请' : this.modal === 'create-room'?'只属于这一次交流':this.modal === 'rooms' ? '加入双人房间' : this.modal === 'server' ? '连接设置' : this.vm.current?.admission==='pending'?'取消本次加入？':'退出并结束本次房间？').fontSize(20).fontWeight(FontWeight.Bold).fontColor(INK).layoutWeight(1)
      Button('×').width(32).height(32).backgroundColor('#F1EFF8').fontColor(MUTED).onClick(() => { this.closeDialog(); })
    }.width('100%')
    if (this.modal === 'friends') { this.addFriendDialog() }
    else if (this.modal === 'requests') { this.friendRequestsDialog() }
    else if(this.modal==='room-privacy'){
      Text('双人房间的文字、草稿和附件仅在运行内存中临时保留。退出后清除；离线设备到期清除，返回前重新核验。不会进入全局搜索、聊天足迹和常规备份。后台宽限60秒，邀请码最长10分钟，房间最长24小时。好友正式记录按现有规则保存。').fontSize(13).fontColor(MUTED).lineHeight(22)
      Text((ServiceEndpoint.production?'正式服务使用HTTPS传输，尚无端到端加密。':'当前开发服务可能使用HTTP，尚无端到端加密。')+'系统隐私窗口按设备支持情况启用；对方仍可自行拍照或记录。旧版本已落盘的房间数据及既有备份尚未物理删除，当前版本封存且不提供访问入口。').fontSize(12).fontColor(MUTED).lineHeight(21)
      if (this.vm.current?.peer) {
        this.smallButton('举报与拉黑', () => {
          this.closeDialog();
          this.vm.safety.report(this.vm.current?.peer || null, this.vm.current?.id || '', true);
        })
      }
    }
    else if(this.modal==='create-room'){
      Text('房内可以回看。任一方退出后，本次内容清除，不进入搜索和聊天足迹。切后台立即遮蔽，短暂离开可在60秒内返回；邀请码最长10分钟，房间最长24小时。').fontSize(13).fontColor(MUTED).lineHeight(22)
      TextInput({placeholder:'本次称呼（选填，默认房主）',text:this.roomAlias}).maxLength(20).height(46).onChange((value:string)=>{this.roomAlias=value;})
      Text('房内只展示本次称呼。对方仍可能自行记录屏幕内容。').fontSize(11).fontColor(MUTED)
      this.smallButton('创建临时房间',()=>{this.vm.action(async()=>{await this.vm.createRoom(this.roomAlias);this.modal='';});},true)
    }
    else if (this.modal === 'rooms') {
      Text('输入六位邀请码，等待房主确认。退出后本次内容清除；短暂离开可在60秒内返回。').fontSize(13).fontColor(MUTED).lineHeight(22).width('100%')
      TextInput({ placeholder: '输入六位邀请码', text: this.field }).maxLength(6).type(InputType.Number).height(46).onChange((value: string) => { this.field = value; })
      TextInput({placeholder:'本次称呼（选填，默认来客）',text:this.roomAlias}).maxLength(20).height(46).onChange((value:string)=>{this.roomAlias=value;})
      Text('房内只展示本次称呼。对方仍可能自行记录屏幕内容。').fontSize(11).fontColor(MUTED)
      this.smallButton('申请加入', () => { this.vm.action(async () => { await this.vm.joinRoom(this.field,this.roomAlias); this.modal = ''; }); }, true)
    } else if (this.modal === 'server') {
      Text('填写要连接的 Typair 服务地址。').fontSize(13).fontColor(MUTED).lineHeight(22)
      TextInput({ placeholder: '输入完整服务地址', text: this.server }).height(48).onChange((value: string) => { this.server = value; })
      Text('检测并保存后会退出当前账号，需要重新登录。').fontSize(11).fontColor(MUTED)
      this.smallButton('检测并保存', () => { this.vm.action(async () => { await this.vm.saveServer(this.server); this.modal = ''; }); }, true)
    } else {
      Text(this.vm.current?.admission==='pending'?'取消后将移除本次加入申请。':'双方将无法继续查看本次内容，邀请码也会失效。断网时先清除本机内容，服务端确认结束或到期清除。').fontSize(14).fontColor(MUTED).lineHeight(24)
      this.smallButton(this.vm.current?.admission==='pending'?'取消并退出':'退出并清除', () => { this.modal='';this.vm.action(async () => { await this.vm.endRoom(); }); }, true)
    }
    this.feedback()
  }

  @Builder
  settingsDetail(name: string) {
    Row() {
      Button('‹').width(44).height(44).fontSize(27).backgroundColor(Color.Transparent).fontColor(PURPLE)
        .accessibilityText('返回').onClick(() => { this.onBackPress(); })
      Text(settingsPageTitle(name)).fontSize(19).fontColor(INK).layoutWeight(1)
      if (name === 'settings-stars') {
        Button() { Image($r('app.media.typair_ui_message')).width(21).height(21).fillColor(PURPLE).accessibilityLevel('no') }
          .width(44).height(44).padding(0).backgroundColor(Color.Transparent).accessibilityText('查看同页邀请')
          .onClick(() => { this.vm.samePage.panel = true; this.vm.samePage.refresh(); })
      }
    }.width('100%').padding({left:8,right:20,top:8,bottom:8})
    if (name.startsWith('account-')) {
      AccountSecurityPanel({vm:this.vm,page:name,onNavigate:(target:string) => { this.vm.navigate(target); }}).layoutWeight(1)
    } else {
      SettingsPanel({vm:this.vm,hub:this.hub,page:name,onNavigate:(target:string) => { this.vm.navigate(target); },
        onConnection:() => { this.server=this.vm.baseURL;this.modal='server'; }}).layoutWeight(1)
    }
  }

  @Builder
  destination(name: string) {
    NavDestination() {
      Column() {
        if (name === 'live') { this.livePage() }
        else if (name === 'history') { this.historyPage() }
        else if (settingsPageTitle(name)) { this.settingsDetail(name) }
        else { ProfilePanel({ hub: this.hub, vm: this.vm, onClose: () => { this.closeProfile(); } }) }
      }.width('100%').height('100%').backgroundColor(name==='live'?Paper.canvas:PAPER).translate({ x: name === 'social' ? this.profileOffset : 0 })
        .onAreaChange((_old: Area, area: Area) => { this.swipeWidth=Number(area.width); this.swipeOriginX=Number(area.globalPosition.x); })
        .parallelGesture(PanGesture({direction:PanDirection.Horizontal,distance:18}).onActionStart((event: GestureEvent) => {this.beginChatSwipe(event);}).onActionEnd((event: GestureEvent) => {this.endChatSwipe(event);}).onActionCancel(() => {this.swipeBlocked=true;}))
    }.hideTitleBar(true).onBackPressed(() => { this.onBackPress(); return true; })
  }

  build() {
    Stack({ alignContent: Alignment.Center }) {
      Stack({ alignContent: Alignment.Center }) {
      if (!this.launch.ready) {
        Column({ space: 18 }) {
          Image($r('app.media.typair_icon')).width(64).height(64).objectFit(ImageFit.Contain)
          Text(this.launch.error || '正在准备你的空间…').fontColor(MUTED).fontSize(15).textAlign(TextAlign.Center)
          if (this.launch.error) {
            Button('重试').backgroundColor(PURPLE).fontColor(Color.White)
              .onClick(() => { this.initializeApplication(); })
          } else { LoadingProgress().width(24).height(24).color(PURPLE) }
        }.width('100%').height('100%').justifyContent(FlexAlign.Center).padding(28).backgroundColor(Paper.card)
      } else {
      Navigation(this.paths) {
        Column() { if (this.vm.sessionState === 'checking' || this.vm.sessionState === 'offline') { this.sessionRecovery() } else if (!this.vm.user) { this.loginPage() } else if (!this.vm.accessReady) { AccountAccessPanel({vm:this.vm}) } else { this.homePage() } }.width('100%').height('100%').backgroundColor(Paper.canvas)
      }.navDestination(this.destination).hideTitleBar(true).mode(NavigationMode.Stack).width('100%').height('100%')
        .enabled(this.modal !== 'consent' && !this.policy.document)
        .accessibilityLevel(this.modal === 'consent' || this.policy.document ? 'no-hide-descendants' : 'auto')
        .customNavContentTransition((from: NavContentInfo, to: NavContentInfo, operation: NavigationOperation) => { return this.profileTransition(from, to, operation); })
      if(this.vm.roomShield && this.vm.current?.type==='room'){
        Column({space:18}){Text('本次房间已遮蔽').fontSize(20).fontColor(INK);Text('确认房间状态后继续，到期后自动清除。').fontSize(13).fontColor(MUTED);Button('重新连接').backgroundColor(PURPLE).onClick(()=>{this.vm.verifyRoom();});Button('退出房间').backgroundColor(Color.Transparent).fontColor(PURPLE).onClick(()=>{this.modal='end';})}.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor(PAPER).padding(24)
      }
      if (this.modal) {
        Column().width('100%').height('100%').backgroundColor('#600F0A25').onClick(() => { this.closeDialog(); })
          .transition(TransitionEffect.OPACITY.animation({ duration: this.motionMs(120) }))
        Scroll() {
          Column({ space: 17 }) {
            if (this.modal === 'consent') {
              ConsentPrompt({ policy: this.policy, saving: this.consentSaving,
                onAccept: () => { this.acceptPolicy(); }, onCancel: () => { this.closeDialog(); } })
            } else { this.modalContent() }
          }.width('100%').padding(23).backgroundColor(Paper.card).borderRadius(25)
        }
          .width('92%').constraintSize({ maxWidth: 440, maxHeight: '82%' }).scrollBar(BarState.Off)
          .enabled(!this.policy.document).accessibilityLevel(this.policy.document ? 'no-hide-descendants' : 'auto')
          .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: 8 })).animation({ duration: this.motionMs(180), curve: Curve.EaseOut }))
      }
      if (!this.vm.roomShield && this.vm.user && (this.vm.page === 'live' || this.vm.page === 'history')) { ChatGallery({ vm: this.vm }) }
      SamePagePanel({vm:this.vm,interactions:this.vm.samePage,blocked:!!this.modal || !!chatMedia.ids.length || !this.launch.ready})
      if(this.vm.user && this.vm.safety.panel){SafetyPanel({vm:this.vm,safety:this.vm.safety,onClose:()=>{this.vm.safety.panel=false;}})}
      }
      }.width('100%').height('100%')
        // The destination is ready under the paper launch layer. It becomes
        // visible during the final reveal, and interactive only after removal.
        .visibility(this.launch.visible && !this.launch.revealing() ? Visibility.Hidden : Visibility.Visible)
        .enabled(!this.launch.visible)
        .accessibilityLevel(this.launch.visible ? 'no-hide-descendants' : 'auto')
      if (this.launch.visible) {
        TypairSplash({ clock: this.launch, reducedMotion: this.vm.reducedMotion })
      }
      if(this.policy.document){LegalReader({documentId:this.policy.document,onClose:()=>{this.policy.document='';}})}
    }.width('100%').height('100%')
  }
}


