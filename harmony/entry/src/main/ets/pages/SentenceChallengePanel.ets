import { ChatStore } from '../model/ChatStore';
import { Paper } from '../model/PaperTheme';
import { writingFamily } from '../model/WritingCore';
import { SentenceWork, SentenceWorkMove } from '../model/SentenceChallenge';
import { Message } from '../model/Models';
import { SentencePreview } from './SentencePreview';

interface SentencePart {
  key: string;
  text: string;
  caret: boolean;
  added: boolean;
}

@Component
export struct SentenceChallengePanel {
  @ObjectLink vm: ChatStore;
  @Prop completed: number = 0;
  @Prop @Watch('progressChanged') workCount: number = 0;
  @Prop compact: boolean = false;
  @State view: string = 'play';
  @State workLevel: number = 0;
  @State workId: string = '';
  @State replay: boolean = false;
  private input: TextAreaController = new TextAreaController();
  private chatInput: TextAreaController = new TextAreaController();
  private chatScroll: Scroller = new Scroller();

  private characters(): string[] { return Array.from(this.vm.challengeGame?.text || ''); }
  private mine(): boolean { return this.vm.challengeGame?.status === 'playing' && this.vm.challengeGame.myTurn; }
  private invited(): boolean { return this.vm.challengeGame?.invited === true; }
  private canPlay(): boolean { return this.vm.connected && this.vm.bothPresent && !this.vm.challengeBusy; }
  private canAdvance(): boolean {
    const game = this.vm.challengeGame;
    return game?.status === 'won' || (game?.status === 'playing' && game.replay === true);
  }
  private status(): string {
    const state = this.vm.challengeGame?.status;
    if (state === 'won') { return this.completed === this.vm.challengeTotal && !this.vm.challengeGame?.replay ? '50 关全部通关' : '通关成功'; }
    if (state === 'pending') {
      if (!this.invited()) { return '等待对方接受'; }
      return this.vm.challengeGame?.replay ? '对方邀请你重玩本关' : `对方邀请你一起扩写第 ${this.vm.challengeGame?.level} 关`;
    }
    if (!this.vm.bothPresent || !this.vm.connected) { return '等对方回到同页'; }
    return this.mine() ? '轮到你' : '轮到对方';
  }

  private parts(): SentencePart[] {
    const parts: SentencePart[] = [];
    const chars = this.characters();
    const last = this.vm.challengeGame?.last;
    for (let index = 0; index <= chars.length; index++) {
      if (this.mine() && index === this.vm.challengeGap) { parts.push({ key: 'caret', text: '│', caret: true, added: false }); }
      if (index < chars.length) {
        parts.push({ key: 'letter-' + index, text: chars[index], caret: false, added: !!last && index >= last.at && index < last.at + last.size });
      }
    }
    return parts;
  }

  private async add(): Promise<void> {
    const sent = await this.vm.playChallenge('turn',this.vm.challengeGap,this.vm.challengeText);
    if (sent) { this.input.stopEditing(); }
  }

  private progressChanged(): void { if (this.view === 'works') { this.vm.loadChallengeWorks(); } }

  private toggleChat(): void {
    if (this.vm.challengeChatOpen) {
      this.chatInput.stopEditing();
      this.vm.setChallengeChatOpen(false);
      return;
    }
    this.input.stopEditing();
    this.view = 'play';
    this.vm.setChallengeChatOpen(true);
    this.vm.loadChatContext().catch(() => {});
  }

  private chatLabel(message: Message): string {
    if (message.text) { return message.text; }
    if (message.stickerId) { return '[贴纸]'; }
    if (message.kind === 'voice') { return '[语音]'; }
    if (message.location) { return '[位置]'; }
    return '[图片]';
  }

  private chooseView(view: string, level: number = 0, id: string = ''): void {
    this.input.stopEditing();
    this.chatInput.stopEditing();
    this.view = view;
    if (view !== 'play') { this.vm.setChallengeChatOpen(false); }
    if (view === 'works') {
      this.workLevel = level;
      this.workId = id;
      this.replay = false;
      this.vm.loadChallengeWorks();
    }
  }

  private visibleWorks(): SentenceWork[] {
    return this.vm.challengeWorks.filter((work: SentenceWork) => !this.workLevel || work.level === this.workLevel);
  }

  private recordKey(work: SentenceWork): string { return work.id || 'level-' + work.level; }

  private expandedWork(work: SentenceWork): boolean {
    if (this.workId === 'closed') { return false; }
    const records = this.visibleWorks();
    const selected = records.find((record: SentenceWork) => this.recordKey(record) === this.workId) || records[0];
    return !!selected && this.recordKey(selected) === this.recordKey(work);
  }

  private async inviteReplay(): Promise<void> {
    const sent = await this.vm.playChallenge('replay',0,'',false,this.workLevel);
    if (sent) { this.vm.setChallengeChatOpen(false); this.chooseView('play'); }
  }

  private alertTitle(): string {
    const count = this.vm.challengeChatUnread;
    return count > 0 ? (count > 99 ? '99+' : count.toString()) + ' 条新消息' : '聊天';
  }

  private alertPreview(): string {
    const message = this.vm.challengeChatLatest;
    if (!message) { return ''; }
    return (this.vm.current?.peer?.nickname || '对方') + '：' + this.chatLabel(message).replace(/\s+/g,' ').trim();
  }

  private alertInk(): string { return this.vm.challengeChatUnread > 0 ? '#FFF9FF' : Paper.purple; }

  @Builder
  chatAlert() {
    Row() {
      Button() {
        Row({space:9}) {
          Stack() {
            Image($r('app.media.typair_ui_message')).width(18).height(18).fillColor(this.alertInk())
              .accessibilityLevel('no')
          }.width(32).height(32).borderRadius(9).backgroundColor(this.vm.challengeChatUnread > 0 ? '#28FFF9FF' : '#E7E0EF')
          Column({space:2}) {
            Text(this.alertTitle()).fontSize(14).fontWeight(FontWeight.Medium).fontColor(this.alertInk())
              .width('100%').maxLines(1)
            if (this.vm.challengeChatUnread > 0) {
              Text(this.alertPreview()).fontSize(12).fontColor(this.alertInk()).width('100%').maxLines(1)
                .textOverflow({overflow:TextOverflow.Ellipsis})
            }
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          Text(this.vm.challengeChatOpen ? '收起 ↑' : this.vm.challengeChatUnread > 0 ? '查看 ›' : '展开 ›')
            .fontSize(12).fontColor(this.alertInk()).maxLines(1)
        }.width('100%')
      }.width('100%').height(this.compact ? 44 : 54).padding({left:11,right:11}).borderRadius(12)
        .backgroundColor(this.vm.challengeChatUnread > 0 ? '#644B96' : Paper.field)
        .accessibilityText(this.vm.challengeChatOpen ? '收起聊天' :
          this.vm.challengeChatUnread > 0 ? this.alertTitle() + '，' + this.alertPreview() + '，查看聊天' : '展开聊天')
        .onClick(() => { this.toggleChat(); })
    }.width('100%').padding({left:17,right:17})
  }

  private chooseLevel(level: number): void {
    if (level <= this.completed) { this.chooseView('works',level); }
    else if (!this.canAdvance() || this.canPlay()) {
      this.chooseView('play');
      if (this.canAdvance()) { this.vm.playChallenge('next'); }
    }
  }

  @Builder
  tab(title: string, view: string) {
    Button(title).fontSize(12).height(35).padding({left:9,right:9}).borderRadius(8)
      .backgroundColor(this.view === view ? Paper.field : Color.Transparent).fontColor(Paper.purple)
      .accessibilityText(this.view === view ? title + '，已选中' : title).onClick(() => { this.chooseView(view); })
  }

  @Builder
  levels() {
    Column({space:8}) {
      Row() {
        Text('关卡').fontSize(14).fontColor(Paper.ink).layoutWeight(1)
        Text('已通关 ' + this.completed + ' / ' + this.vm.challengeTotal).fontSize(12).fontColor(Paper.muted)
      }.width('100%')
      if (this.canAdvance() && this.completed < this.vm.challengeTotal && (!this.vm.connected || !this.vm.bothPresent)) {
        Text(this.vm.challengeGame?.replay ? '等对方回到同页后，就可以邀请进入下一关。' : '等对方回到同页后，就可以切换关卡。').fontSize(12).fontColor(Paper.muted).width('100%')
      }
      Grid() {
        ForEach(Array.from({length:this.vm.challengeTotal},(_value: object,index: number) => index+1), (level: number) => {
          GridItem() {
            Button() {
              Column({space:1}) {
                Text(level.toString().padStart(2,'0')).fontSize(13).fontColor(Paper.purple)
                if (level <= this.completed+1) {
                  Text(level <= this.completed ? '已通关' : '可玩').fontSize(10).fontColor(Paper.muted)
                }
              }
            }.width('100%').height(44).padding(0).backgroundColor(level <= this.completed+1 ? Paper.field : Color.Transparent)
              .borderRadius(8).border({width:1,color:level === this.completed+1 ? Paper.purple : Paper.line})
              .accessibilityText('第 ' + level + ' 关，' + (level <= this.completed ? '已通关' : level === this.completed+1 ? '可玩' : '未解锁'))
              .enabled(level <= this.completed || (level === this.completed+1 && (!this.canAdvance() || this.canPlay())))
              .onClick(() => { this.chooseLevel(level); })
          }
        }, (level: number) => String(level))
      }.columnsTemplate('1fr 1fr 1fr 1fr 1fr').columnsGap(5).rowsGap(5).height('100%').layoutWeight(1)
    }.width('100%').layoutWeight(1).padding({left:17,right:17})
  }

  @Builder
  works() {
    Column({space:8}) {
      Row() {
        Text(this.workLevel ? '第 ' + this.workLevel + ' 关作品' : '通关记录').fontSize(14).fontColor(Paper.ink).layoutWeight(1)
        if (!this.workLevel) { Text(this.workCount + ' 篇作品').fontSize(12).fontColor(Paper.muted) }
      }.width('100%')
      if (this.workLevel) {
        Button('邀请重玩第 ' + this.workLevel + ' 关').fontSize(12).height(37).backgroundColor(Paper.purple).fontColor(Color.White)
          .enabled((this.vm.challengeGame?.status === 'playing' || this.vm.challengeGame?.status === 'won') && this.canPlay())
          .onClick(() => { this.inviteReplay(); })
        if (this.vm.challengeError) { Text(this.vm.challengeError).fontSize(12).fontColor('#99516B').width('100%') }
        else if (this.vm.challengeGame?.status === 'pending') { Text('正在等待邀请结果。').fontSize(12).fontColor(Paper.muted).width('100%') }
        else if (!this.vm.connected || !this.vm.bothPresent) { Text('等对方回到同页就可以邀请。').fontSize(12).fontColor(Paper.muted).width('100%') }
        else if (this.vm.challengeGame?.status === 'playing') {
          Text('对方接受后，当前关卡的未通关进度将被清除。').fontSize(12).fontColor(Paper.muted).width('100%')
        }
      }
      if (this.vm.challengeWorksError) {
        Text(this.vm.challengeWorksError).fontSize(12).fontColor(Paper.muted).width('100%')
        Button('重试').fontSize(12).onClick(() => { this.vm.loadChallengeWorks(); })
      } else if (!this.vm.challengeWorks.length) {
        Text(this.vm.challengeWorksLoading ? '正在读取通关记录…' : '通关后，共同完成的句子会留在这里。')
          .fontSize(13).fontColor(Paper.muted).width('100%')
      }
      Scroll() {
        Column({space:7}) {
          ForEach(this.visibleWorks(),(work: SentenceWork) => {
            Column({space:4}) {
              Button('第 ' + work.level + ' 关' + ((work.attempt || 1) > 1 ? ' · 第 ' + work.attempt + ' 次' : '') + ' · ' + Array.from(work.text).length + ' 字')
                .fontSize(13).height(40).fontColor(Paper.purple).backgroundColor(Color.Transparent)
                .onClick(() => { this.workId = this.expandedWork(work) ? 'closed' : this.recordKey(work); this.replay = false; })
              if (this.expandedWork(work)) {
                Text('起始句 · ' + work.seed).fontSize(12).fontColor(Paper.muted).width('100%')
                Text(work.text).fontSize(21).fontFamily(writingFamily('hand')).lineHeight(31).fontColor(Paper.purple).width('100%')
                Button(this.replay ? '收起每轮补字' : '查看每轮补字').fontSize(12).height(36)
                  .fontColor(Paper.purple).backgroundColor(Paper.field).onClick(() => { this.replay = !this.replay; })
                if (this.replay) {
                  Flex({wrap:FlexWrap.Wrap}) {
                    ForEach(work.moves, (move: SentenceWorkMove) => {
                      Text((move.own ? '你' : '对方') + '补「' + move.text + '」').fontSize(11).fontColor(Paper.muted).margin({right:7,bottom:4})
                    })
                  }.width('100%')
                }
              }
              Divider().color(Paper.line)
            }.alignItems(HorizontalAlign.Start).width('100%')
          }, (work: SentenceWork) => this.recordKey(work))
        }.alignItems(HorizontalAlign.Start).width('100%')
      }.width('100%').layoutWeight(1).align(Alignment.TopStart)
    }.width('100%').layoutWeight(1).padding({left:17,right:17})
  }

  @Builder
  quickChat() {
    Column({space:4}) {
      Row() {
        Text('聊天').fontSize(13).fontColor(Paper.purple).layoutWeight(1)
        Text(this.status()).fontSize(12).fontColor(Paper.muted)
      }.width('100%')
      Scroll(this.chatScroll) {
        Column({space:5}) {
          ForEach(this.vm.contextMessages,(message: Message) => {
            Text() {
              Span((message.senderId === this.vm.user?.id ? '我' : this.vm.current?.peer?.nickname || '对方') + '　')
                .fontSize(11).fontColor(Paper.purple)
              Span(this.chatLabel(message)).fontSize(13).fontColor(Paper.ink)
            }.width('100%').wordBreak(WordBreak.NORMAL)
          },(message: Message) => message.id)
        }.width('100%').onAreaChange(() => { this.chatScroll.scrollEdge(Edge.Bottom); })
      }.width('100%').layoutWeight(1).align(Alignment.TopStart)
        .onAreaChange(() => { this.chatScroll.scrollEdge(Edge.Bottom); })
      if (this.vm.sentenceNeedsAttention) { SentencePreview({vm:this.vm,compact:true}) }
      if (this.vm.stickerDraft || this.vm.attachmentDrafts.length) {
        Text((this.vm.stickerDraft ? '待发送贴纸' : '') +
          (this.vm.attachmentDrafts.length ? (this.vm.stickerDraft ? ' · ' : '') + this.vm.attachmentDrafts.length + ' 个待发送附件' : ''))
          .fontSize(11).fontColor(Paper.muted).width('100%')
      }
      Row({space:6}) {
        TextArea({text:this.vm.ownText,placeholder:'写条聊天消息…',controller:this.chatInput})
          .layoutWeight(1).height(this.compact ? 40 : 54).maxLength(4000).padding(6).backgroundColor(Paper.field)
          .fontSize(15).fontColor(Paper.ink).accessibilityText('聊天消息')
          .onChange((value: string, preview: PreviewText) => { this.vm.changeText(value,!!preview?.value); })
        Button('发送').fontSize(13).height(38).backgroundColor(Paper.purple).fontColor(Color.White).focusOnTouch(false)
          .enabled(!this.vm.composing && (!!this.vm.ownText.trim() || !!this.vm.stickerDraft || !!this.vm.attachmentDrafts.length))
          .onClick(() => { this.vm.send(); })
      }.width('100%')
    }.width('100%').layoutWeight(1).padding({left:17,right:17,bottom:8})
  }

  @Builder
  arrow(label: string, description: string, direction: number, enabled: boolean) {
    Button(label).fontSize(18).width(42).height(37).padding(0).borderRadius(8).backgroundColor(Paper.field)
      .fontColor(Paper.purple).accessibilityText(description).enabled(enabled && this.canPlay()).onClick(() => { this.vm.challengeGap += direction; })
  }

  build() {
    Column({space:9}) {
      this.chatAlert()
      if (this.vm.challengeTotal > 1) {
        Row({space:5}) {
          this.tab(this.invited() && this.view !== 'play' ? '扩写邀请' : '一起扩写','play')
          this.tab('关卡','levels')
          this.tab('通关记录','works')
        }.width('100%').justifyContent(FlexAlign.Center)
      }
      if (this.view === 'levels') { this.levels() }
      else if (this.view === 'works') { this.works() }
      else {
      Column({space:7}) {
        Row() {
          Text('第 ' + (this.vm.challengeGame?.level || 1) + ' 关 / ' + this.vm.challengeTotal + (this.vm.challengeGame?.replay ? ' · 重玩' : '')).fontSize(13).fontColor(Paper.purple).layoutWeight(1)
          Text(this.characters().length + ' / 30 字').fontSize(12).fontColor(Paper.muted)
        }.width('100%')
        Progress({ value: Math.min(30,this.characters().length), total: 30, type: ProgressType.Linear }).width('100%').color(Paper.purple).style({strokeWidth:3})
        Scroll() {
          Text() {
            ForEach(this.parts(), (part: SentencePart) => {
              Span(part.text).fontColor(Paper.purple).fontSize(part.caret ? 15 : 22)
                .textBackgroundStyle({color:part.added ? Paper.field : Color.Transparent,radius:3})
            }, (part: SentencePart) => part.key + part.text + part.added)
          }.width('100%').fontFamily(writingFamily('hand')).lineHeight(35).wordBreak(WordBreak.NORMAL)
        }.width('100%').layoutWeight(1).align(Alignment.TopStart)
        Row({space:6}) {
          if (this.mine()) {
            this.arrow('←','插入光标左移',-1,this.vm.challengeGap > 0)
            this.arrow('→','插入光标右移',1,this.vm.challengeGap < this.characters().length)
          }
          Blank()
          Button('回到聊天').fontSize(12).height(37).fontColor(Paper.purple).backgroundColor(Color.Transparent).onClick(() => {
            this.input.stopEditing(); this.chatInput.stopEditing(); this.vm.setChallengeMode(false);
          })
        }.width('100%')
      }.width('100%').layoutWeight(1).padding({left:17,right:17,top:10})
      if (this.vm.challengeChatOpen) { this.quickChat() }
      else {
      Row({space:12}) {
        Divider().layoutWeight(1).color(Paper.line)
        Text('“').fontSize(23).fontColor(Paper.muted)
        Divider().layoutWeight(1).color(Paper.line)
      }.height(26).padding({left:17,right:17})
      Column({space:8}) {
        Row() {
          Text(this.vm.challengeGame?.status === 'won' ? '已存入通关记录' : '我').fontSize(12).fontColor(Paper.purple).layoutWeight(1)
          Text(this.status()).fontSize(12).fontColor(Paper.muted)
        }.width('100%')
        if (this.vm.challengeGame?.status === 'playing') {
          TextArea({text:this.vm.challengeText,placeholder:'接着写…',controller:this.input}).maxLength(12).width('100%').layoutWeight(1)
            .backgroundColor(Color.Transparent).fontFamily(writingFamily('hand')).fontSize(22).fontColor(Paper.ink)
            .padding(0).accessibilityText('扩写内容').enabled(this.mine() && this.canPlay())
            .onChange((value: string) => { this.vm.challengeText = value; this.vm.challengeError = ''; })
        } else { Blank() }
        if (this.vm.challengeError) { Text(this.vm.challengeError).fontSize(12).fontColor('#99516B').width('100%') }
        if (this.invited() && this.vm.challengeGame?.replacesActiveGame) {
          Text('接受后，当前这局扩写的进度将被清除。').fontSize(12).fontColor(Paper.muted).width('100%')
        }
        Row({space:7}) {
          Blank()
          if (this.vm.challengeGame?.status === 'pending') {
            Button(this.invited() ? '暂不参加' : '取消邀请').fontSize(12).height(39).fontColor(Paper.purple)
              .backgroundColor(Paper.field).enabled(!this.vm.challengeBusy).onClick(() => { this.vm.playChallenge('decline'); })
            if (this.invited()) {
              Button('接受').fontSize(13).height(39).backgroundColor(Paper.purple).fontColor(Color.White)
                .enabled(this.canPlay()).onClick(() => { this.vm.playChallenge('accept'); })
            }
          } else if (this.vm.challengeGame?.status === 'won') {
            if (this.vm.challengeTotal > 1) {
              Button('查看作品').fontSize(12).height(39).fontColor(Paper.purple).backgroundColor(Paper.field)
                .onClick(() => { this.chooseView('works',this.vm.challengeGame?.level || this.completed,this.vm.challengeGame?.id || ''); })
            }
            if (this.completed < this.vm.challengeTotal) {
              Button(this.vm.challengeGame?.replay ? '邀请进入下一关' : '下一关').fontSize(13).height(39).backgroundColor(Paper.purple).fontColor(Color.White)
                .enabled(this.canPlay()).onClick(() => { this.vm.playChallenge('next'); })
            }
          } else {
            Button('补上').fontSize(13).height(39).backgroundColor(Paper.purple).fontColor(Color.White)
              .enabled(this.canPlay() && this.mine() && !!this.vm.challengeText.trim()).onClick(() => { this.add(); })
          }
        }.width('100%').height(43)
      }.width('100%').layoutWeight(1).padding({left:17,right:17,bottom:8})
      }
      }
      if (this.view !== 'play') {
        Button('回到聊天').fontSize(12).height(37).fontColor(Paper.purple).backgroundColor(Color.Transparent)
          .onClick(() => { this.vm.setChallengeMode(false); })
      }
    }.width('100%').height('100%').backgroundColor(Paper.canvas)
  }
}
