import { Paper } from '../model/PaperTheme';
import { Conversation, User } from '../model/Models';
import { ChatStore } from '../model/ChatStore';
import { SocialStore } from '../model/SocialStore';
import { FriendsData, FriendRow, ConversationData } from '../model/ListData';
import { SecureImage } from './ProfilePanel';
const PURPLE: string = Paper.purple; const MUTED: string = Paper.muted;
@Component
struct FriendAvatar {
  @Prop user: User | null = null;
  @Prop epoch: number = 0;
  @Prop sizeValue: number = 46;
  @Prop room: boolean = false;
  build() {
    Stack() {
      SecureImage({mediaId:this.room ? '' : this.user?.avatarMediaId || '',epoch:this.epoch,widthValue:this.sizeValue,heightValue:this.sizeValue,radius:this.sizeValue/2,fallback:this.room ? '✦' : this.user?.avatar || '◌'})
      if (!this.room && (this.user?.presence === 'online' || this.user?.presence === 'dnd')) {
        Circle().width(Math.round(this.sizeValue*0.24)).height(Math.round(this.sizeValue*0.24))
          .fill(this.user?.presence === 'dnd' ? '#B56C78' : '#3E927C').stroke(Paper.canvas).strokeWidth(2)
          .position({x:this.sizeValue*0.85-Math.round(this.sizeValue*0.24)/2,y:this.sizeValue*0.85-Math.round(this.sizeValue*0.24)/2}).hitTestBehavior(HitTestMode.None)
      }
    }.width(this.sizeValue).height(this.sizeValue).accessibilityGroup(true).accessibilityText(this.room ? '双人房间' : (this.user?.nickname || '朋友')+'的头像'+(this.user?.presence === 'online' ? '，在线' : this.user?.presence === 'dnd' ? '，勿扰' : ''))
  }
}
@Component
export struct ConversationRows {
  @ObjectLink vm: ChatStore;
  @ObjectLink hub: SocialStore;
  @Prop @Watch('sync') items: Conversation[] = [];
  @Prop @Watch('sync') query: string = '';
  @Prop @Watch('closeIfInactive') active: boolean = true;
  onRowTouch: (timestamp: number, open: boolean) => void = () => {};
  onBadgeTouch: (timestamp: number) => void = () => {};
  private openedId: string = '';
  private source: ConversationData = new ConversationData();
  @State private visibleCount: number = 0;
  @State private draggedId: string = '';
  @State private draggedCount: number = 0;
  @State private dragX: number = 0;
  @State private dragY: number = 0;
  private dragStartX: number = 0;
  private dragStartY: number = 0;
  private listX: number = 0;
  private listY: number = 0;
  private scroller: ListScroller = new ListScroller();
  aboutToAppear(): void { this.sync(); }
  private closeIfInactive(): void {
    if (!this.active) { this.scroller.closeAllSwipeActions(); this.openedId = ''; this.draggedId = ''; }
  }
  private holdUnread(item: Conversation, event: GestureEvent): void {
    const finger = event.fingerList.find((value: FingerInfo) => !!value);
    if (!finger || !this.active) { return; }
    this.draggedCount = item.unreadCount || 0;
    this.dragStartX = finger.globalX; this.dragStartY = finger.globalY;
    this.dragX = this.dragStartX; this.dragY = this.dragStartY;
    this.draggedId = item.id;
  }
  private moveUnread(event: GestureEvent): void {
    if (!this.draggedId) { return; }
    const finger = event.fingerList.find((value: FingerInfo) => !!value);
    if (finger) { this.dragX = finger.globalX; this.dragY = finger.globalY; }
  }
  private releaseUnread(item: Conversation, event: GestureEvent): void {
    if (this.draggedId !== item.id) { return; }
    this.moveUnread(event);
    const moved = Math.hypot(this.dragX - this.dragStartX, this.dragY - this.dragStartY) >= 18;
    this.draggedId = '';
    if (moved && this.active) { this.act(item, 'read'); }
  }
  private title(item: Conversation): string { return item.type==='room'?'本次双人房间':item.peer?.nickname || item.title; }
  private preview(item: Conversation): string { if(item.type==='room')return item.admission==='pending'?'等待房主确认':'进行中 · 退出后清除';const m = item.lastMessage; return m ? m.text || (m.kind === 'sticker' ? '[贴纸]' : m.kind === 'image' ? '[图片]' : m.kind === 'voice' ? '[语音]' : m.kind === 'location' ? '[位置]' : '') : item.type === 'room' ? item.status === 'ended' ? '房间已结束，聊天记录仍在' : '邀请码 ' + item.inviteCode : '说点什么，开始这次交流'; }
  private time(value: string): string { const date = new Date(value); return date.toDateString() === new Date().toDateString() ? date.getHours().toString().padStart(2, '0') + ':' + date.getMinutes().toString().padStart(2, '0') : (date.getMonth() + 1) + '/' + date.getDate(); }
  private sync(): void { const q = this.query.trim().toLowerCase(); const rows = this.items.filter((item: Conversation) => this.title(item).toLowerCase().includes(q)); this.visibleCount = rows.length; this.source.update(rows); }
  private act(item: Conversation, action: string): void {
    this.scroller.closeAllSwipeActions();
    if (action === 'delete') {
      this.getUIContext().showAlertDialog({ title: '删除聊天？', message: '将清除你这一侧的聊天记录并移出消息列表，好友关系和对方的记录不受影响。', primaryButton: { value: '取消', action: () => {} }, secondaryButton: { value: '删除', fontColor: '#E45159', action: () => { this.vm.action(async () => { await this.vm.conversationAction(item.id, 'delete'); }); } } });
      return;
    }
    this.vm.action(async () => { await this.vm.conversationAction(item.id, action); });
  }
  @Builder
  actionButton(item: Conversation, label: string, action: string, width: number, background: string, ink: string) {
    Button({type:ButtonType.Normal}) {
      Text(label).width('100%').fontSize(14).minFontSize(11).maxFontSize(14).maxLines(1).textOverflow({overflow:TextOverflow.Clip}).textAlign(TextAlign.Center).fontColor(ink)
    }.width(width).height(82).padding({left:6,right:6}).borderRadius(0).backgroundColor(background).onClick(() => { this.act(item, action); })
  }
  @Builder
  rowActions(item: Conversation) {
    Row() {
      if(item.type==='room'){Button('退出房间').height(82).width(110).backgroundColor('#A16C85').onClick(()=>{this.vm.action(async()=>{await this.vm.openConversation(item);this.vm.leaveConversation();});})}else{
      this.actionButton(item, item.unreadCount ? '标为已读' : '标为未读', item.unreadCount ? 'read' : 'unread', 100, Paper.actionUnreadBackground, Paper.actionUnreadInk)
      this.actionButton(item, '不显示', 'hide', 76, Paper.actionHideBackground, Paper.actionHideInk)
      this.actionButton(item, '删除', 'delete', 68, Paper.actionDeleteBackground, Paper.actionDeleteInk)
      }
    }.height(82)
  }
  @Builder
  unreadNumber(count: number) {
    Text(count > 99 ? '99+' : count.toString()).fontSize(10).fontColor(Color.White).height(20)
      .constraintSize({ minWidth: 20 }).padding({ left: 4, right: 4 }).textAlign(TextAlign.Center)
      .backgroundColor(PURPLE).borderRadius(10)
  }
  @Builder
  unreadBadge(item: Conversation) {
    Stack() {
      this.unreadNumber(item.unreadCount || 0)
    }.constraintSize({ minWidth: 30, minHeight: 32 }).opacity(this.draggedId === item.id ? 0 : 1)
      .accessibilityText(`${item.unreadCount} 条未读消息，长按拖动可标为已读`)
      .onTouch((event: TouchEvent) => { if (event.type === TouchType.Down) { this.onBadgeTouch(event.timestamp); } })
      .priorityGesture(GestureGroup(GestureMode.Sequence,
        LongPressGesture({ fingers: 1, duration: 350 }).onAction((event: GestureEvent) => { this.holdUnread(item, event); }),
        PanGesture({ fingers: 1, direction: PanDirection.All, distance: 4 })
          .onActionUpdate((event: GestureEvent) => { this.moveUnread(event); })
          .onActionEnd((event: GestureEvent) => { this.releaseUnread(item, event); })
      ).onCancel(() => { this.draggedId = ''; }))
  }
  build() {
    Stack({ alignContent: Alignment.TopStart }) {
    List({ scroller: this.scroller }) {
      if (this.query.trim() && !this.visibleCount) { ListItem() { Text('没有匹配的会话').fontSize(13).fontColor(MUTED).padding(20) } }
      LazyForEach(this.source, (item: Conversation) => {
        ListItem() {
          Row({ space: 13 }) {
            FriendAvatar({user:item.peer,epoch:this.hub.mediaEpoch,sizeValue:46,room:item.type==='room'})
            Column({ space: 5 }) {
              Row() { Text(this.title(item)).fontSize(15).fontWeight(FontWeight.Medium).fontColor(Paper.ink).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1); if (item.lastMessage && item.type!=='room') { Text(this.time(item.lastMessage.createdAt)).fontSize(11).fontColor(MUTED) } }.width('100%')
              Row({ space: 8 }) { Text(this.preview(item)).fontSize(13).fontColor(MUTED).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1); if (item.unreadCount) { this.unreadBadge(item) } }.width('100%')
            }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          }.width('100%').constraintSize({minHeight:82}).padding({ top: 16, bottom: 16 }).backgroundColor(Paper.canvas)
            .onClick(() => { this.vm.action(async () => { await this.vm.openConversation(item); }); })
        }.swipeAction({ end: { builder: () => { this.rowActions(item); }, onStateChange: (state: SwipeActionState) => { if(state === SwipeActionState.EXPANDED) {this.openedId=item.id;} else if(state === SwipeActionState.COLLAPSED && this.openedId === item.id) {this.openedId='';} } }, edgeEffect: SwipeEdgeEffect.None })
          .onTouch((event: TouchEvent) => { if(event.type === TouchType.Down) {this.onRowTouch(event.timestamp, !!this.openedId);} })
      }, (item: Conversation) => item.id + ':' + (item.peer?.presence || '') + ':' + (item.unreadCount || 0))
    }.width('100%').height('100%').divider({strokeWidth:0.5,color:Paper.line}).cachedCount(3).maintainVisibleContentPosition(true).scrollBar(BarState.Off)
    if (this.draggedId) {
      Stack() { this.unreadNumber(this.draggedCount) }
        .width(32).height(32).position({ x: this.dragX - this.listX - 16, y: this.dragY - this.listY - 16 })
        .hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
    }
    }.width('100%').layoutWeight(1).onAreaChange((_old: Area, area: Area) => {
      this.listX = Number(area.globalPosition.x); this.listY = Number(area.globalPosition.y);
    })
  }
}
@Component
export struct ContactRows {
  @ObjectLink vm: ChatStore;
  @ObjectLink hub: SocialStore;
  @Prop @Watch('sync') items: User[] = [];
  @Prop @Watch('sync') query: string = '';
  @State letters: string[] = [];
  @State private visibleCount: number = 0;
  private source: FriendsData = new FriendsData();
  private scroller: Scroller = new Scroller();
  private indexes: Map<string, number> = new Map();
  aboutToAppear(): void { this.sync(); }
  private initial(user: User): string {
    const value = (user.nickname || user.username).charAt(0).toUpperCase(); if (/^[A-Z]$/.test(value)) { return value; } if (!/[\u4e00-\u9fff]/.test(value)) { return '#'; }
    const boundaries: string[] = ['阿','芭','擦','搭','蛾','发','噶','哈','击','喀','垃','妈','拿','哦','啪','期','然','撒','塌','挖','昔','压','匝']; const letters = 'ABCDEFGHJKLMNOPQRSTWXYZ';
    for (let i = boundaries.length - 1; i >= 0; i--) { if (value.localeCompare(boundaries[i], 'zh-CN') >= 0) { return letters.charAt(i); } } return '#';
  }
  private sync(): void {
    const q = this.query.toLowerCase(), rows: FriendRow[] = [], groups: Map<string, User[]> = new Map();
    this.items.filter((user: User) => (user.nickname + ' ' + user.username).toLowerCase().includes(q)).sort((a: User, b: User) => a.nickname.localeCompare(b.nickname, 'zh-CN')).forEach((user: User) => { const letter = this.initial(user); const group = groups.get(letter) || []; group.push(user); groups.set(letter, group); });
    this.indexes.clear(); const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').filter((letter: string) => groups.has(letter));
    letters.forEach((letter: string) => { this.indexes.set(letter, rows.length); rows.push({ key: 'group:' + letter, letter: letter, user: null }); groups.get(letter)!.forEach((user: User) => { rows.push({ key: user.id, letter: letter, user: user }); }); });
    this.letters = letters; this.visibleCount = rows.length; this.source.update(rows);
  }
  build() {
    Row() {
      List({ scroller: this.scroller }) {
        if (this.query.trim() && !this.visibleCount) { ListItem() { Text('没有找到这位好友').fontSize(13).fontColor(MUTED).padding(20) } }
        LazyForEach(this.source, (row: FriendRow) => { ListItem() {
          if (!row.user) { Text(row.letter).fontSize(12).fontColor(PURPLE).width('100%').padding({ top: 10, bottom: 6 }).backgroundColor(Color.Transparent) }
          else {
            Row({ space: 8 }) {
              Row({space:13}) {
                FriendAvatar({user:row.user,epoch:this.hub.mediaEpoch,sizeValue:40})
                Text(row.user.nickname).fontSize(15).fontColor(Paper.ink).maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis}).layoutWeight(1)
              }.layoutWeight(1).constraintSize({minHeight:48}).onClick(() => { if (row.user) { this.hub.openProfile(row.user.id); } })
              Button({type:ButtonType.Circle}) {Image($r('app.media.typair_ui_message')).width(18).height(18).fillColor(MUTED)}
                .width(44).height(44).backgroundColor(Color.Transparent).accessibilityText('和' + row.user.nickname + '聊天')
                .onClick(() => {if(row.user) {this.vm.action(async () => {if(row.user) {await this.vm.openFriend(row.user.id);}});}})
            }.width('100%').padding({top:10,bottom:10}).backgroundColor(Paper.canvas).border({width:{bottom:0.5},color:Paper.line})
          }
        } }, (row: FriendRow) => row.key + ':' + (row.user?.presence || ''))
      }.layoutWeight(1).height('100%').cachedCount(5).maintainVisibleContentPosition(true).scrollBar(BarState.Off)
      if(this.items.length > 12 && this.letters.length > 1 && !this.query.trim()) {
        AlphabetIndexer({ arrayValue: this.letters, selected: 0 }).font({ size: 11 }).itemSize(22).color(PURPLE).width(24)
          .onSelect((selected: number) => { const index = this.indexes.get(this.letters[selected]); if (index !== undefined) { this.scroller.scrollToIndex(index, false, ScrollAlign.START); } })
      }
    }.width('100%').layoutWeight(1)
  }
}
