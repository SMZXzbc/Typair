import {TextSelection,MarkRect,layoutRects} from '../model/TextMarks';
import { SentencePreview } from './SentencePreview';
import { SentenceChallengePanel } from './SentenceChallengePanel';
import { Paper } from '../model/PaperTheme';
import { PaperStars } from './PaperStars';
import { PaperHold, PaperPoint, blankPaperPoint } from '../model/PaperStars';
import {ChatTextDecorations} from './ChatTextDecorations';
import {vibrator} from '@kit.SensorServiceKit';
import {StickerMoment,safeLanding} from '../model/StickerPlay';
import {StickerPlacement} from '../model/Models';
import {stickerPoint} from '../model/StickerDragState';
import {ChatStickerMoment,ChatStickerPickup} from './ChatStickerMoment';
import {writingFamily,writingInk,writingStyle,WritingStyle} from '../model/WritingCore';
import {ChatWritingText} from './ChatWritingText';
import { image } from '@kit.ImageKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { util } from '@kit.ArkTS';
import { currentLocation } from '../network/ChatLocation';
import { chat, ChatStore } from '../model/ChatStore';
import { ChatMedia, ChatLocation, Message } from '../model/Models';
import { STICKERS, StickerEntry, ownSticker, stickerFile, stickerThumbnail, stickerLabel } from '../model/ChatCatalog';
import { StickerDragState, StickerRect, stickerFrame } from '../model/StickerDragState';
import { ChatStickerReveal } from './ChatStickerReveal';
import { ChatStickerTrace } from './ChatStickerFlight';
import { ChatMessage, ChatImage } from './ChatMessage';
import { chatMedia } from '../model/ChatMediaStore';
import { ChatVoice, chatVoice } from '../network/ChatVoice';
import { MediaDraft, pickImage, takePhoto, cropImage, packImage } from '../network/MediaTools';
import { SecureImage } from './ProfilePanel';

const INK: string = '#29283B';
const MUTED: string = '#827A9D';
const PURPLE: string = '#7568DC';
const SAME_PAGE_INK: string = '#7754A1';
const SAME_PAGE_LINE: string = '#BBA7CD';
const SAME_PAGE_GLOW: string = '#AD81E2';
const ARRIVAL_FLASH_DELAY: number = 440;
const ARRIVAL_SWEEP_MS: number = 570;
const ARRIVAL_TOTAL_MS: number = 780;

@Component
struct StickerCategoryTab {
  @Prop label: string = '';
  @Prop category: string = '';
  @Prop selected: boolean = false;
  onChoose: () => void = () => {};
  build() {
    Button(this.label).id(`chat-sticker-category-${this.category}`).fontSize(12).height(34)
      .fontColor(this.selected ? Color.White : PURPLE).backgroundColor(this.selected ? PURPLE : '#EEE9FA').borderRadius(11)
      .accessibilityText(this.selected ? `${this.label}，已选择` : this.label).onClick(this.onChoose)
  }
}

@Component
export struct ChatPresenceAvatar {
  @ObjectLink vm: ChatStore;
  @Prop @Watch('syncPresence') present: boolean = false;
  @Prop @Watch('syncPresence') reduced: boolean = false;
  @State showMark: boolean = true;
  @State haloAlpha: number = 0;
  @State haloScale: number = 1;
  private wasPresent: boolean = false;
  private mounted: boolean = false;
  private flashTimer: number = -1;

  aboutToAppear(): void { this.mounted = true; this.wasPresent = this.present; }
  aboutToDisappear(): void { this.mounted = false; this.stopArrival(); }
  private stopArrival(): void {
    clearTimeout(this.flashTimer); this.flashTimer = -1;
    this.showMark = true; this.haloAlpha = 0; this.haloScale = 1;
  }
  private syncPresence(): void {
    if (!this.mounted) { return; }
    const arrived = this.present && !this.wasPresent;
    this.wasPresent = this.present;
    if (!this.present || this.reduced) { this.stopArrival(); return; }
    if (!arrived) { return; }
    this.showMark = false;
    this.flashTimer = setTimeout(() => {
      this.flashTimer = -1;
      this.showMark = true; this.haloAlpha = .62; this.haloScale = 1;
      this.getUIContext().animateTo({ duration: ARRIVAL_TOTAL_MS - ARRIVAL_FLASH_DELAY, curve: Curve.EaseOut }, () => {
        this.haloAlpha = 0; this.haloScale = 1.24;
      });
    }, ARRIVAL_FLASH_DELAY);
  }
  build() {
    Stack() {
      if (this.vm.current?.peer?.avatarMediaId) { SecureImage({ mediaId: this.vm.current.peer.avatarMediaId, epoch: this.vm.chatMediaEpoch, widthValue: 36, heightValue: 36, radius: 12, fallback: this.vm.current.peer.avatar }) }
      else { Text(this.vm.current?.peer?.avatar || '✦').fontSize(19).fontColor(PURPLE).width(36).height(36).textAlign(TextAlign.Center).backgroundColor('#EEEAFB').borderRadius(12) }
      if (this.present && !this.reduced) {
        Row().width(42).height(42).border({width:2,color:SAME_PAGE_GLOW}).borderRadius(15)
          .opacity(this.haloAlpha).scale({x:this.haloScale,y:this.haloScale})
      }
      if (this.present && this.showMark) {
        Row().width(42).height(42).border({width:1.5,color:SAME_PAGE_INK}).borderRadius(15)
        Row({space:2}) {
          Circle({width:4,height:4}).fill(Paper.canvas)
          Circle({width:4,height:4}).fill(Paper.canvas)
        }.padding({left:4,right:4,top:3,bottom:3}).border({width:1.5,color:Paper.canvas})
          .backgroundColor(SAME_PAGE_INK).borderRadius(8).align(Alignment.BottomEnd).translate({x:4,y:3})
      }
    }.width(42).height(42).hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
  }
}

@Component
struct ChatPresenceSeam {
  @Prop @Watch('syncPresence') present: boolean = false;
  @Prop @Watch('syncPresence') reduced: boolean = false;
  @State sweeping: boolean = false;
  @State sweepPosition: number = 0;
  @State leftWidth: number = 0;
  @State rightWidth: number = 0;
  @State centerGlow: number = 0;
  private wasPresent: boolean = false;
  private mounted: boolean = false;
  private sweepTimer: number = -1;
  private flashTimer: number = -1;
  private finishTimer: number = -1;

  aboutToAppear(): void { this.mounted = true; this.wasPresent = this.present; }
  aboutToDisappear(): void { this.mounted = false; this.stopArrival(); }
  private stopArrival(): void {
    clearTimeout(this.sweepTimer); clearTimeout(this.flashTimer); clearTimeout(this.finishTimer);
    this.sweeping = false; this.sweepPosition = 0; this.centerGlow = 0;
  }
  private syncPresence(): void {
    if (!this.mounted) { return; }
    const arrived = this.present && !this.wasPresent;
    this.wasPresent = this.present;
    if (!this.present || this.reduced) { this.stopArrival(); return; }
    if (!arrived) { return; }
    this.sweeping = true;
    this.sweepTimer = setTimeout(() => {
      this.getUIContext().animateTo({ duration: ARRIVAL_SWEEP_MS, curve: Curve.EaseOut }, () => { this.sweepPosition = 1; });
    }, 16);
    this.flashTimer = setTimeout(() => {
      this.centerGlow = .65;
      this.getUIContext().animateTo({ duration: ARRIVAL_TOTAL_MS - ARRIVAL_FLASH_DELAY, curve: Curve.EaseOut }, () => { this.centerGlow = 0; });
    }, ARRIVAL_FLASH_DELAY);
    this.finishTimer = setTimeout(() => { this.stopArrival(); }, ARRIVAL_TOTAL_MS);
  }

  @Builder
  rail(left: boolean) {
    Stack({alignContent:left ? Alignment.Start : Alignment.End}) {
      Divider().width('100%').color(this.present ? SAME_PAGE_LINE : Paper.line)
      if (this.sweeping && !this.reduced) {
        Row().width('52%').height(2).borderRadius(1)
          .linearGradient({direction:left ? GradientDirection.Right : GradientDirection.Left, colors:[[Color.Transparent,0],[SAME_PAGE_GLOW,1]]})
          .translate({x:(left ? this.leftWidth : -this.rightWidth) * (this.sweepPosition * 1.52 - .52)})
      }
    }.height(10).layoutWeight(1).clip(true).onAreaChange((_old: Area, area: Area) => {
      const width = Number(area.width);
      if (left && width !== this.leftWidth) { this.leftWidth = width; }
      if (!left && width !== this.rightWidth) { this.rightWidth = width; }
    })
  }

  build() {
    Row({space:9}) {
      this.rail(true)
      Stack({alignContent:Alignment.Center}) {
        if (this.sweeping && !this.reduced) {
          Row().width(31).height(14).borderRadius(7).backgroundColor('#EBDDF8').opacity(this.centerGlow)
        }
        if (this.present) {
          Row({space:2}) {
            Circle({width:4,height:4}).fill(SAME_PAGE_INK)
            Divider().width(17).color(SAME_PAGE_INK)
            Circle({width:4,height:4}).fill(SAME_PAGE_INK)
          }
        }
        Text('“').fontSize(23).fontColor(this.present ? SAME_PAGE_INK : '#B9A9C6')
          .opacity(this.present ? 1 : .55).translate({y:this.present ? -5 : 0})
      }.width(29).height(30)
      this.rail(false)
    }.width('100%').height(36).padding({left:18,right:18})
      .hitTestBehavior(HitTestMode.None).accessibilityLevel('no-hide-descendants')
  }
}

@Component
export struct ChatPanel {
  @ObjectLink vm: ChatStore;
  @Prop @Watch('peerChanged') peerRevision: string = '';
  @Prop @Watch('keyboardChanged') keyboardHeight: number = 0;
  @Prop @Watch('sentenceSettled') sentRevision: number = 0;
  @State ownAlpha: number = 1;
  private settleTimer: number = -1;
  private pendingPanel: string = '';
  private externalPicker: boolean = false;
  @State locationPoint: ChatLocation | null = null;
  @State locating: boolean = false;
  @State locationSending: boolean = false;
  @State locationError: string = '';
  private locationKey: string = '';
  private locationSequence: number = 0;
  private async locate(): Promise<void> {
    this.cancelPreview(); this.controller.stopEditing(); this.vm.chatPanel='location';
    this.locationPoint=null;this.locationError='';this.locating=true;this.locationKey=util.generateRandomUUID();
    const sequence=++this.locationSequence,owner=this.vm.user?.id,id=this.vm.current?.id;
    if(!this.vm.context || !id) {this.locating=false;return;}
    try {const point=await currentLocation(this.vm.context);if(sequence===this.locationSequence && owner===this.vm.user?.id && id===this.vm.current?.id && this.vm.page==='live') {this.locationPoint=point;}}
    catch(error) {if(sequence===this.locationSequence) {this.locationError=(error as Error).message;}}
    finally {if(sequence===this.locationSequence) {this.locating=false;}}
  }
  private async sendPoint(): Promise<void> {
    if(!this.locationPoint || this.locationSending) {return;}this.locationSending=true;this.locationError='';
    const sequence=this.locationSequence;
    try {await this.vm.sendLocation(this.locationPoint,this.locationKey);if(sequence===this.locationSequence) {this.closePanel();this.locationPoint=null;}}
    catch(_) {if(sequence===this.locationSequence) {this.locationError='位置未确认发送，点击重试';}}
    finally {this.locationSending=false;}
  }
  private keyboardChanged(): void {if(this.keyboardHeight===0 && this.pendingPanel) {const panel=this.pendingPanel;setTimeout(() => {if(this.keyboardHeight===0 && this.pendingPanel===panel && this.vm.page==='live') {this.vm.chatPanel=panel;this.pendingPanel='';}},16);}}
  private sentenceSettled(): void {if(!this.sentRevision || !this.vm.motionAllowed()) {return;}clearTimeout(this.settleTimer);this.ownAlpha=0.7;this.settleTimer=setTimeout(() => {this.getUIContext().animateTo({duration:170,curve:Curve.EaseOut},() => {this.ownAlpha=1;});},16);}
  private writer(own: boolean): WritingStyle {return own ? writingStyle({font:this.vm.chatPreferences.writerFont || 'hand',ink:this.vm.chatPreferences.writerInk || 'purple'}) : writingStyle(this.vm.peerLiveStyle || this.vm.latestPeer?.writingStyle || this.vm.current?.peer?.writingStyle || null);}
  private bodyFont(own: boolean): string {return this.vm.chatPreferences.readerFont && this.vm.chatPreferences.readerFont!=='original' ? this.vm.chatPreferences.readerFont : this.writer(own).font;}
  private bodyInk(own: boolean): string {return writingInk(this.writer(own).ink);}
  private appearance(font: string,ink: string,reader: string): void {this.run(async () => {await this.vm.setWritingAppearance(font,ink,reader);});}
  @State voice: ChatVoice = chatVoice;
  @State drag: StickerDragState = new StickerDragState();
  @State visibleStickers: StickerEntry[] = [];
  @State peerRect: StickerRect = { x: 0, y: 0, width: 0, height: 0 };
  @State ownRect: StickerRect = { x: 0, y: 0, width: 0, height: 0 };
  @State sceneRect: StickerRect = {x:0,y:0,width:360,height:600};
  @State peerContent:StickerRect={x:0,y:0,width:0,height:0};
  @State private holdingStar: boolean = false;
  @State private holdScale: number = .3;
  @State private holdPoint: PaperPoint = {x:.5,y:.62};
  private paperHold: PaperHold = new PaperHold();
  private holdTimer: number = -1;
  private starsVisible(): boolean { return this.vm.page==='live' && this.vm.connected && this.vm.isActive() && !!this.vm.current?.peer && this.vm.current?.status==='active' && this.vm.samePage.preferences.knocksEnabled; }
  private starsAllowed(): boolean { return this.starsVisible() && this.vm.bothPresent && !this.vm.composing && !this.drag.active && !this.vm.chatPanel && !this.imageDraft && !this.voice.recording && !this.voice.draft; }
  private cancelStarHold(): void { clearTimeout(this.holdTimer); this.paperHold.cancel(); this.holdingStar=false; }
  private starTouch(event: TouchEvent): void {
    if(event.type===TouchType.Up || event.type===TouchType.Cancel || event.touches.length!==1){this.cancelStarHold();return;}
    const touch=event.touches[0],x=touch.windowX,y=touch.windowY;
    if(event.type===TouchType.Move){this.paperHold.move(x,y);if(!this.paperHold.active){this.cancelStarHold();}return;}
    if(event.type!==TouchType.Down){return;}
    this.cancelStarHold();
    if(!this.starsAllowed() || !this.vm.samePage.knockReady){return;}
    const point=blankPaperPoint(x,y,this.peerRect,this.peerContent);if(!point){return;}
    const id=this.vm.current?.id || '',session=this.vm.sessionRevision();
    this.paperHold.begin(x,y,point,Date.now());this.holdPoint=point;this.holdingStar=true;this.holdScale=.3;
    if(this.vm.motionAllowed()){this.getUIContext().animateTo({duration:550,curve:Curve.Linear},()=>{this.holdScale=1;});}
    this.holdTimer=setTimeout(()=>{
      const ready=this.paperHold.fire(Date.now());this.cancelStarHold();
      if(!ready || !this.starsAllowed() || session!==this.vm.sessionRevision() || id!==this.vm.current?.id || !blankPaperPoint(x,y,this.peerRect,this.peerContent)){return;}
      this.vm.markPaperStarsSeen();this.vm.samePage.knock(id,true,ready);
    },560);
  }
  private starHintVisible(): boolean { return this.starsAllowed() && !this.vm.paperStarsSeen && this.peerRect.height-(this.peerContent.y+this.peerContent.height-this.peerRect.y)>90; }
  @State inputRect:StickerRect={x:0,y:0,width:0,height:0};
  private ignoreStickerTapUntil: number = 0;
  @State stickerCategory: string = 'jelly';
  @State selectedSticker: string = '';
  @State editing: boolean = false;
  @State imagePreview: image.PixelMap | null = null;
  @State imageDraft: MediaDraft | null = null;
  @State loading: boolean = false;
  @State availableHeight: number = 600;
  @State peerNewContent: boolean = false;
  private peerAtBottom: boolean = true;
  private peerFollowTimer: number = -1;
  private peerScrollProgrammatic: boolean = false;
  private peerScroller: Scroller = new Scroller();
  private controller: TextAreaController = new TextAreaController();
  @State penOpen:boolean=false;
  @State penDismissed:boolean=false;
  private penVisible():boolean{return !this.drag.active&&!this.vm.chatPanel&&!this.imageDraft&&!this.voice.recording&&!this.voice.draft&&!this.vm.ownSent&&!this.vm.sending&&!this.vm.composing&&(this.penOpen||!this.penDismissed&&this.editing&&this.vm.ownSelection.end>this.vm.ownSelection.start);}
  private penSize():number{return Math.max(28,Math.min(36,Math.floor((this.availableHeight-126)/10)));}
  private penHeight():number{return Math.min(this.penSize()*10+54,Math.max(80,this.availableHeight-72));}
  private closePen():void{this.penOpen=false;this.penDismissed=true;}
  @State ownScrollEpoch:number=0;
  private ownMirrorController:TextController=new TextController();
  private ownRects(start:number,end:number):MarkRect[]{try{const r=this.controller.getTextContentRect();return layoutRects(this.ownMirrorController.getLayoutManager(),start,end,r.x,r.y);}catch(_){return [];}}
  private mark(kind:string,color:string='yellow'):void{this.vm.markText(kind,color);this.selectionStart=this.vm.ownSelection.start;this.selectionEnd=this.vm.ownSelection.end;if(this.selectionStart===this.selectionEnd){this.controller.caretPosition(this.selectionEnd);}else{this.controller.setTextSelection(this.selectionStart,this.selectionEnd,{menuPolicy:MenuPolicy.HIDE});}}
  private selectionStart: number = 0;
  private selectionEnd: number = 0;
  private sequence: number = 0;
  private packing: Set<image.PixelMap> = new Set();
  private previewConversationId: string = '';
  private backHandler: () => boolean = () => { return this.back(); };
  private swipeHandler: (x: number, y: number) => boolean = (x: number, y: number) => {
    if (this.vm.page !== 'live') { return true; }
    if (this.drag.active || this.imageDraft || this.voice.recording || this.voice.draft || this.loading || !!this.vm.chatPanel || this.vm.composing) { return false; }
    if (y >= this.ownRect.y + 30 && y <= this.ownRect.y + this.ownRect.height) { return false; }
    if (y > this.peerRect.y + 32 && y < this.peerRect.y + this.peerRect.height && this.vm.latestPeer?.media?.length) { return false; }
    return true;
  };
  private suspendHandler: () => void = () => {this.cancelStarHold();this.closePen();this.pendingPanel='';this.controller.stopEditing(); this.editing = false; this.cancelDrag(false); if(!this.externalPicker) {this.cancelPreview();} };

  aboutToAppear(): void { this.vm.onChatBack = this.backHandler; this.vm.onChatSuspend = this.suspendHandler; this.vm.onChatSwipeAllowed = this.swipeHandler; this.stickerCategory = this.vm.chatPreferences.stickerPack || 'jelly'; this.refreshStickers(); }
  aboutToDisappear(): void {
    this.cancelStarHold();
    clearTimeout(this.settleTimer);clearTimeout(this.peerFollowTimer);++this.locationSequence;this.pendingPanel='';this.cancelDrag(false); this.cancelPreview(); chatMedia.clear();
    if (this.vm.onChatBack === this.backHandler) { this.vm.onChatBack = () => false; }
    if (this.vm.onChatSuspend === this.suspendHandler) { this.vm.onChatSuspend = () => {}; }
    if (this.vm.onChatSwipeAllowed === this.swipeHandler) { this.vm.onChatSwipeAllowed = () => true; }
  }
  private back(): boolean {
    if (this.vm.challengeOpen) { this.vm.setChallengeMode(false); return true; }
    if(this.penVisible()){this.closePen();return true;}
    if (this.drag.active) { this.cancelDrag(true); return true; }
    if (this.imageDraft || this.voice.recording || this.voice.draft) { this.cancelPreview(); return true; }
    if (this.vm.chatPanel) { this.closePanel(); return true; }
    return false;
  }
  private peerChanged(): void {
    if (!this.peerAtBottom) { this.peerNewContent = true; return; }
    this.followPeer();
  }
  private followPeer(): void {
    clearTimeout(this.peerFollowTimer);
    this.peerFollowTimer = setTimeout(() => {
      if (this.vm.page !== 'live' || !this.peerAtBottom) { return; }
      this.peerScrollProgrammatic = true; this.peerScroller.scrollEdge(Edge.Bottom); this.peerNewContent = false;
      this.peerFollowTimer = setTimeout(() => { this.peerScrollProgrammatic = false; },32);
    },16);
  }
  private cancelPreview(): void {
    if (this.previewConversationId) { this.vm.setChatPreview(false, this.previewConversationId); this.previewConversationId = ''; }
    ++this.sequence; const pixel = this.imagePreview; this.imageDraft = null; this.imagePreview = null; if (pixel && !this.packing.has(pixel)) { pixel.release(); } this.voice.cancel(); this.loading = false;
  }
  private toggle(panel: string): void {
    this.refreshStickers();
    this.controller.stopEditing(); this.editing = false;
    const next = this.vm.chatPanel === panel || this.pendingPanel===panel ? '' : panel;
    if(next && this.keyboardHeight>0) {this.pendingPanel=next;this.vm.chatPanel='';return;}this.pendingPanel='';
    this.getUIContext().animateTo({ duration: this.vm.motionAllowed() ? 140 : 0, curve: Curve.EaseOut }, () => { this.vm.chatPanel = next; });
  }
  private closePanel(): void {
    ++this.locationSequence;this.locating=false;this.locationPoint=null;this.locationError='';
    this.pendingPanel='';
    this.controller.stopEditing(); this.editing = false;
    animateTo({ duration: this.vm.motionAllowed() ? 140 : 0, curve: Curve.EaseOut }, () => { this.vm.chatPanel = ''; });
  }
  private choosePack(id: string): void {
    if (this.stickerCategory === id) { return; }
    this.stickerCategory = id;
    this.refreshStickers();
    this.run(async () => { await this.vm.setStickerPack(id); });
  }
  private refreshStickers(): void { this.visibleStickers = STICKERS.filter((entry: StickerEntry) => entry.pack === this.stickerCategory); }
  private async joinPeerChallenge(): Promise<void> {
    const id = this.vm.current?.id;
    const visit = this.vm.peerChallengeVisit;
    if (!id || !visit || this.vm.challengeBusy) { return; }
    if (!this.vm.challengeGame) { await this.vm.refreshChallenge(); }
    if (this.vm.current?.id !== id || this.vm.peerChallengeVisit !== visit || !this.vm.challengeGame) { return; }
    this.controller.stopEditing();
    this.closePen();
    this.vm.setChallengeMode(true);
  }

  private openChallenge(): void {
    if (this.vm.peerChallengeVisit) { this.joinPeerChallenge(); return; }
    const id = this.vm.current?.id;
    const proceed = () => {
      if (this.vm.current?.id !== id) { return; }
      this.controller.stopEditing();
      this.closePen();
      if (this.vm.challengeGame) { this.vm.setChallengeMode(true); }
      else { this.vm.playChallenge('start',0,'',true); }
    };
    if (this.vm.challengeSeen) { proceed(); return; }
    this.getUIContext().showAlertDialog({
      title: '一起扩写',
      message: '用左右箭头选位置。两个人轮流补 1～2 个汉字，达到 30 字就通关。',
      primaryButton: { value:'稍后', action:() => {} },
      secondaryButton: { value:'开始', action:() => { this.vm.markChallengeSeen(); proceed(); } }
    });
  }
  private stickerTap(id: string): void { if (this.drag.active || Date.now() < this.ignoreStickerTapUntil) { return; } this.selectedSticker = id; this.vm.chatPanel = 'sticker-preview'; }
  private stage(own: boolean): StickerRect {
    const rect = own ? this.ownRect : this.peerRect;
    return { x: rect.x + 16, y: rect.y + 42, width: Math.max(0, rect.width - 32), height: Math.max(0, rect.height - 60) };
  }
  private cardFrame(own: boolean): StickerRect {
    const point = this.vm.revealPoint || { x: 0.5, y: 0.5 };
    const frame = stickerFrame(this.stage(own), point), rect = own ? this.ownRect : this.peerRect;
    return { x: frame.x - rect.x, y: frame.y - rect.y, width: frame.width, height: frame.height };
  }
  private haptic():void{if(this.vm.chatPreferences.stickerHaptics!==false&&this.vm.motionAllowed()){try{vibrator.startVibration({type:'time',duration:10},{usage:'touch'}).catch(()=>{});}catch(_){}}}
  private momentFrame(moment:StickerMoment):StickerRect{
    const own=moment.side==='own',point=moment.point||this.safePoint(own)||{x:.7,y:.6};
    // A supplied placement is the sender's chosen landing. Re-running text
    // avoidance here moves it again on the receiving device.
    return stickerFrame(this.stage(own),point);
  }
  private safePoint(own:boolean,x:number=-1,y:number=-1):StickerPlacement|null{
    const stage=this.stage(own),raw:StickerPlacement|null=x<0?{x:.6,y:.65}:stickerPoint(stage,x,y);if(!raw){return null;}const obstacles:StickerRect[]=[];
    if(own){try{const r=this.controller.getTextContentRect();if(r&&this.inputRect.width){const left=this.inputRect.x+this.getUIContext().px2vp(r.x),top=Math.max(this.inputRect.y,this.inputRect.y+px2vp(r.y));obstacles.push({x:left,y:top,width:Math.max(8,px2vp(r.width)),height:Math.min(this.inputRect.height,Math.max(this.compact()?34:41,px2vp(r.height)))});}}catch(_){obstacles.push({x:stage.x,y:stage.y,width:stage.width,height:Math.min(stage.height,Math.max(41,Math.ceil(this.vm.ownText.length/12)*41))});}}
    else if(this.peerContent.height){obstacles.push(this.peerContent);}
    const frame=stickerFrame(stage,raw),safe=safeLanding(frame,stage,obstacles);if(safe.width<frame.width){return{x:1,y:0,corner:true};}return stickerPoint(stage,safe.x+safe.width/2,safe.y+safe.height/2);
  }
  private returnMoment(key:string,event:GestureEvent):void{const moment=this.vm.stickerMoments.find((m:StickerMoment)=>m.key===key);if(!moment){return;}this.vm.holdSticker(key);this.startStickerDrag(moment.stickerId,event,key);}
  private flightFrame(): StickerRect {return stickerFrame(this.stage(this.vm.revealSide === 'own'),this.vm.revealPoint || {x:0.5,y:0.5});}
  private cancelDrag(restore: boolean): void {
    const panel = this.drag.returnPanel;
    const same = this.drag.conversationId === this.vm.current?.id && this.drag.userId === this.vm.user?.id;
    const wasActive = this.drag.active; this.drag.cancel(); this.ignoreStickerTapUntil = Date.now() + 350;
    if (wasActive) { this.controller.stopEditing(); this.editing = false; }
    if (restore && wasActive && same && this.vm.isActive() && this.vm.page === 'live') { this.vm.chatPanel = panel || 'stickers'; this.refreshStickers(); }
  }
  private startStickerDrag(id: string, gesture: GestureEvent,sourceKey:string=''): void {
    const finger = gesture.fingerList.find((item: FingerInfo) => !!item);
    if (!finger || this.loading || this.voice.recording || this.vm.sending || this.vm.composing || !this.vm.connected || !this.vm.current?.peer || this.vm.current.status !== 'active' || !this.vm.isActive()) { return; }
    if (!this.drag.begin(id, this.vm.current.id, this.vm.user?.id || '', this.vm.chatPanel)) { return; }
    this.drag.sourceId=sourceKey;this.haptic();
    this.drag.record(this.sceneRect,finger.globalX,finger.globalY);
    const serial = this.drag.serial; this.ignoreStickerTapUntil = Date.now() + 10000;
    this.controller.stopEditing(); this.editing = false;
    try {
      // UIContext owns the OS drag session, so removing the picker source does
      // not remove the gesture handler halfway through the drag.
      const pending = this.getUIContext().getDragController().executeDrag(() => { this.stickerDragPreview(id); }, { pointerId: finger.id, touchPoint: { x: 48, y: 48 } });
      this.getUIContext().animateTo({ duration: this.vm.motionAllowed() ? 160 : 0, curve: Curve.EaseOut }, () => { this.vm.chatPanel = ''; });
      pending.then(() => { if (serial === this.drag.serial && this.drag.active) { this.cancelDrag(true); } }).catch(() => { if (serial === this.drag.serial) { this.cancelDrag(true); this.vm.notice = '未能拿起贴纸，可重新长按或点按预览发送'; } });
    } catch (error) { this.cancelDrag(true); this.vm.notice = '未能拿起贴纸，可点按预览发送'; }
  }
  private moveSticker(event: DragEvent): void {
    if (!this.drag.active) { return; }
    if (this.editing) { this.controller.stopEditing(); this.editing = false; }
    this.drag.moveBetween(this.stage(false),this.stage(true),this.sceneRect,event.getWindowX(),event.getWindowY());
    // moveBetween already bounds the release point to the selected pane.
    // Text avoidance is for automatic sends; it must not override a manual drop.
    if(this.drag.valid&&this.drag.sourceId&&this.drag.point.target==='sender'){this.drag.valid=false;}
  }
  private dropSticker(event: DragEvent): void {
    // Hand the OS preview back immediately; the chat overlay owns the flight.
    // A custom drop flag without executeDropAnimation can retain the drag window.
    event.useCustomDropAnimation = false;
    if (deviceInfo.sdkApiVersion >= 18 && event.executeDropAnimation) { event.useCustomDropAnimation = true; event.executeDropAnimation(() => {}); }
    if (!this.drag.active) { event.setResult(DragResult.DRAG_FAILED); return; }
    this.moveSticker(event); const id = this.drag.stickerId;
    const point = this.drag.take(this.vm.current?.id || '', this.vm.user?.id || '');
    this.controller.stopEditing(); this.editing = false;
    this.ignoreStickerTapUntil = Date.now() + 350;
    if (!point || !this.vm.connected || !this.vm.isActive() || this.vm.current?.status !== 'active') { event.setResult(DragResult.DRAG_FAILED); this.vm.chatPanel = 'stickers'; this.refreshStickers(); return; }
    event.setResult(DragResult.DRAG_SUCCESSFUL); this.vm.chatPanel = '';
    const sourceKey=this.drag.sourceId;this.run(async () => {if(sourceKey){await this.vm.interactSticker(sourceKey,'return',point);}else{await this.vm.placeSticker(id,point);}});
  }
  @Builder
  stickerDragPreview(id: string) {ChatStickerPickup({stickerId:id,reduced:!this.vm.motionAllowed()})}
  private largeReveal(own: boolean): boolean { return !this.compact() && this.availableHeight >= 700 && (own ? !this.vm.ownText && !this.vm.ownSent && !this.vm.stickerDraft && !this.vm.attachmentDrafts.length && !this.vm.replyDraft && !this.vm.referenceLabel : !this.vm.peerText && !this.vm.latestPeer); }
  private async chooseImage(capture: boolean = false): Promise<void> {
    this.cancelPreview(); this.controller.stopEditing(); this.vm.chatPanel = ''; const sequence = ++this.sequence;
    const id = this.vm.current?.id; const owner = this.vm.user?.id;
    if (!id) { return; } this.previewConversationId = id; this.vm.setChatPreview(true, id);
    this.externalPicker=true;
    try {
    const draft = capture && this.vm.context ? await takePhoto(this.vm.context) : await pickImage('chat'); if (!draft || sequence !== this.sequence || owner !== this.vm.user?.id || id !== this.vm.current?.id) { if (sequence === this.sequence) { this.cancelPreview(); } return; }
    const pixel = await cropImage(draft, 1, 0.5, 0.5, false);
    if (sequence !== this.sequence || owner !== this.vm.user?.id || id !== this.vm.current?.id) { pixel.release(); return; }
    this.imageDraft = draft; this.imagePreview = pixel;
    } catch (error) { if (sequence === this.sequence) { this.cancelPreview(); } throw new Error((error as Error).message || '图片选择失败'); }
    finally {this.externalPicker=false;}
  }
  private async beginVoice(): Promise<void> {
    this.cancelPreview(); const id = this.vm.current?.id;
    if (!id || !this.vm.context) { return; }
    this.previewConversationId = id; this.vm.setChatPreview(true, id); this.vm.chatPanel = '';
    try { await this.voice.begin(this.vm.context); }
    catch (error) { this.cancelPreview(); throw new Error((error as Error).message || '无法开始录音'); }
  }
  private async addPreview(): Promise<void> {
    if (this.loading) { return; } this.loading = true;
    const sequence = this.sequence;
    try {
      if (this.imagePreview) {
        const pixel = this.imagePreview; this.packing.add(pixel); let bytes: ArrayBuffer;
        try { bytes = await packImage(pixel); } finally { this.packing.delete(pixel); if (this.imagePreview !== pixel) { pixel.release(); } }
        if (sequence !== this.sequence) { return; } await this.vm.uploadChatMedia(bytes, 'image');
      }
      else if (this.voice.draft) { await this.vm.uploadChatMedia(this.voice.draft, 'voice'); }
      if (sequence === this.sequence) { this.cancelPreview(); }
    } finally { if (sequence === this.sequence) { this.loading = false; } }
  }
  private cardColor(_own: boolean): string {return '#FCFAF6';}
  private compact(): boolean { if (this.drag.active) { return false; } return !!this.vm.chatPanel || !!this.imageDraft || this.voice.recording || !!this.voice.draft || this.availableHeight < 420; }
  private sendable(): boolean { return !this.imageDraft && !this.voice.recording && !this.voice.draft && !this.loading && (!!this.vm.ownText.trim() || !!this.vm.stickerDraft || !!this.vm.attachmentDrafts.length); }
  private panelHeight(normal: number): number { return this.availableHeight < 300 ? 64 : this.availableHeight < 340 ? 84 : this.availableHeight < 400 ? 100 : this.availableHeight < 480 ? 118 : this.availableHeight < 550 ? 160 : normal; }
  private stickerHeight(): number { return Math.max(96, this.panelHeight(260)); }
  private showPeer(): boolean {return true;}
  private run(operation: () => Promise<void>): void { this.vm.action(operation); }

  @Builder
  chip(label: string, action: () => void, active: boolean = false) {
    Button(label).fontSize(12).height(34).fontColor(active ? Color.White : PURPLE).backgroundColor(active ? PURPLE : '#EEE9FA').borderRadius(11).onClick(action)
  }
  @Builder
  panelClose() {
    Button('收起').id('chat-panel-close').fontSize(12).height(36).padding({ left: 9, right: 9 }).fontColor(MUTED).backgroundColor(Color.Transparent).borderRadius(10)
      .accessibilityText('收起聊天面板').onClick(() => { this.closePanel(); })
  }
  @Builder
  challengeReminder() {
    Row({ space: 9 }) {
      Image($r('app.media.typair_ui_gamepad')).width(20).height(20).accessibilityLevel('no')
      Text(`${this.vm.current?.peer?.nickname || '对方'}在扩写`).fontSize(13).fontWeight(FontWeight.Medium)
        .fontColor(Paper.ink).layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
      Button('去扩写', { type: ButtonType.Normal }).id('chat-challenge-join').height(44).padding({ left: 4, right: 4 })
        .fontSize(13).fontColor(Paper.purple).backgroundColor(Color.Transparent).focusOnTouch(false)
        .enabled(!this.vm.challengeBusy).onClick(() => { this.joinPeerChallenge(); })
    }.width('100%').padding({ left: 12, right: 10 }).backgroundColor(Paper.tint).borderRadius(12)
      .border({ width: 0.5, color: Paper.line })
      .transition(TransitionEffect.OPACITY.animation({ duration: this.vm.motionAllowed() ? 180 : 0 }))
  }

  @Builder
  participant() {
    Stack({ alignContent: Alignment.TopEnd }) {
    Column({ space: 7 }) {
      if (this.vm.challengeReminderVisible) { this.challengeReminder() }
      Scroll(this.peerScroller) {
        Column() {
          if (this.vm.peerTyping || !this.vm.latestPeer) {
            ChatWritingText({text:this.vm.peerText,fresh:this.vm.peerTyping,marks:this.vm.peerTextMarks,selection:this.vm.peerSelection,active:this.vm.peerWriting,font:this.bodyFont(false),ink:this.bodyInk(false),reduced:!this.vm.motionAllowed(),fontSizeValue:this.compact()?19:23})
          } else if(!this.vm.latestPeer.media?.length && !this.vm.latestPeer.location && !this.vm.latestPeer.replyTo && !this.vm.latestPeer.reference) {
            ChatWritingText({text:this.vm.latestPeer.text,marks:this.vm.latestPeer.textMarks||[],fresh:false,font:this.bodyFont(false),ink:this.bodyInk(false),reduced:!this.vm.motionAllowed(),fontSizeValue:this.compact()?19:23})
          } else { ChatMessage({ vm: this.vm, message: this.vm.latestPeer, compact: this.compact(), hideSticker: true }) }
        }.width('100%').onAreaChange((_old:Area,area:Area)=>{this.peerContent={x:Number(area.globalPosition.x),y:Number(area.globalPosition.y),width:Number(area.width),height:Number(area.height)};if(this.peerAtBottom){this.followPeer();}})
      }.width('100%').layoutWeight(1).scrollBar(BarState.Auto).align(Alignment.TopStart)
        .onTouch((event:TouchEvent)=>{if(event.type===TouchType.Move){this.peerScrollProgrammatic=false;clearTimeout(this.peerFollowTimer);this.peerAtBottom=false;}})
        .onScroll((_x: number, _y: number) => { if(this.peerScrollProgrammatic){return;}this.peerAtBottom = this.peerScroller.isAtEnd(); if (this.peerAtBottom) { this.peerNewContent = false; } })
      if (this.peerNewContent) { Text('↓ 有新内容，点按查看').fontSize(11).fontColor(PURPLE).width('100%').textAlign(TextAlign.End).onClick(() => { this.peerAtBottom = true; this.peerNewContent = false; this.followPeer(); }) }
    }.width('100%').height('100%').padding({left:this.compact()?9:18,right:(this.compact()?9:18)+(this.penVisible()?54:0),top:this.compact()?9:18,bottom:this.compact()?9:18})
    if (this.drag.active) {
      Text(this.drag.valid ? '松手发送到这里' : '拖到此处发送 · 移出取消').fontSize(11).fontColor(PURPLE).padding(8).backgroundColor('#EDE6FB').borderRadius(10).align(Alignment.Bottom).margin({ bottom: 8 }).hitTestBehavior(HitTestMode.None)
    }
    if(this.starHintVisible()){Text('长按空白，送出星光').fontSize(11).fontColor('#9A8FA5').width('100%').textAlign(TextAlign.Center).position({x:0,y:Math.max(55,(this.peerContent.y+this.peerContent.height-this.peerRect.y+this.peerRect.height-34)/2)}).hitTestBehavior(HitTestMode.None)}
    if(this.holdingStar){Column().width(38).height(38).backgroundColor(Color.Transparent).border({width:1,color:'#BDA8CF'}).borderRadius(19).opacity(.5).scale({x:this.holdScale,y:this.holdScale}).position({x:this.holdPoint.x*this.peerRect.width-19,y:this.holdPoint.y*this.peerRect.height-19}).hitTestBehavior(HitTestMode.None)}
    }.width('100%').layoutWeight(1).constraintSize({minHeight:0}).borderRadius(0).backgroundColor(this.cardColor(false))
      .onTouch((event:TouchEvent)=>{this.starTouch(event);})
      .onAreaChange((_old: Area, area: Area) => { const rect: StickerRect = { x: Number(area.globalPosition.x), y: Number(area.globalPosition.y), width: Number(area.width), height: Number(area.height) }; if (rect.x !== this.peerRect.x || rect.y !== this.peerRect.y || rect.width !== this.peerRect.width || rect.height !== this.peerRect.height) { this.peerRect = rect; } })
  }
  @Builder
  composer() {
    Stack({ alignContent: Alignment.TopEnd }) {
    Column({ space: 7 }) {
      if (this.vm.sending || this.vm.ownStatus.startsWith('发送失败') || !this.vm.shareDraft) {
        Text(this.vm.sending ? '发送中' : this.vm.ownStatus.startsWith('发送失败') ? '发送失败' : '仅自己可见')
          .fontSize(11).fontColor(MUTED).width('100%')
      }
      if (this.vm.outgoingPreview) {
        SentencePreview({vm:this.vm,compact:this.compact()})
      }
      if (this.vm.referenceLabel) { Text(`引用 · ${this.vm.referenceLabel}`).fontSize(12).fontColor(PURPLE).maxLines(2).width('100%') }
      if (this.vm.stickerDraft) {
        Row() {
          Image($rawfile(`stickers/${stickerFile(this.vm.stickerDraft)}`)).width(this.vm.chatPanel ? 44 : 92).height(this.vm.chatPanel ? 44 : 92).objectFit(ImageFit.Contain)
          Column({ space: 6 }) { Text(stickerLabel(this.vm.stickerDraft)).fontSize(12).fontColor(MUTED); Row({ space: 4 }) { this.chip('预览与收藏', () => { this.selectedSticker = this.vm.stickerDraft; this.toggle('sticker-preview'); }); this.chip('移除', () => { this.vm.removeAttachment(); }) } }
          Blank()
        }.width('100%')
      }
      if (this.vm.attachmentDrafts.length) {
        Scroll() { Row({ space: 8 }) {
          ForEach(this.vm.attachmentDrafts, (media: ChatMedia) => {
            Column({ space: 4 }) {
              if (media.kind === 'image') { ChatImage({ mediaId: media.id, epoch: this.vm.chatMediaEpoch, edge: this.compact() ? 32 : 64 }) }
              else { Text(`🎙 ${Math.round(media.durationMs / 1000)}″`).fontSize(17).fontColor(PURPLE).height(46) }
              Text('移除').fontSize(11).fontColor(MUTED).onClick(() => { this.vm.removeAttachment(media.id); })
            }
          }, (media: ChatMedia) => media.id)
        } }.scrollable(ScrollDirection.Horizontal).width('100%').height(this.compact() ? 48 : 88)
      }
      if (this.vm.ownSent && (this.vm.latestOwn?.media?.length || this.vm.latestOwn?.location)) { Scroll() {ChatMessage({vm:this.vm,message:this.vm.latestOwn,compact:true,hideSticker:true})}.height(this.compact()?64:130).width('100%') }
      Stack({alignContent:Alignment.TopStart}) {
      Text(this.vm.ownText,{controller:this.ownMirrorController}).fontFamily(writingFamily(this.bodyFont(true))).fontSize(this.compact()?19:23).lineHeight(this.compact()?34:41).width('100%').wordBreak(WordBreak.NORMAL).opacity(0).hitTestBehavior(HitTestMode.None).accessibilityLevel('no').onAreaChange(()=>{++this.ownScrollEpoch;})
      TextArea({ text: this.vm.ownText, placeholder: this.vm.stickerDraft || this.vm.attachmentDrafts.length ? '添加一句说明（可选）' : '写点什么…', controller: this.controller })
        .id('chat-draft-input').fontFamily(writingFamily(this.bodyFont(true))).fontSize(this.compact()?19:23).lineHeight(this.compact()?34:41)
        .fontColor(this.bodyInk(true)).placeholderColor('#A69BBE').backgroundColor(Color.Transparent).maxLength(4000).opacity(this.ownAlpha)
        .height('100%').constraintSize({minHeight:0}).padding(0).enabled(!this.drag.active)
        .onAreaChange((_old:Area,area:Area)=>{this.inputRect={x:Number(area.globalPosition.x),y:Number(area.globalPosition.y),width:Number(area.width),height:Number(area.height)};})
        .onWillInsert((_value: InsertValue): boolean => {return !this.drag.active;})
        .onWillDelete((_value: DeleteValue): boolean => {return !this.drag.active;})
        .allowDrop([]).focusable(!this.drag.active).hitTestBehavior(this.drag.active ? HitTestMode.None : HitTestMode.Default)
        .onChange((value: string, preview: PreviewText) => {this.vm.changeText(value,!!preview?.value);})
        .onTextSelectionChange((start: number,end: number) => {if(this.selectionStart!==start||this.selectionEnd!==end){this.penDismissed=false;}this.selectionStart=start;this.selectionEnd=end;this.vm.changeSelection(start,end,this.editing);})
        .onEditChange((editing: boolean) => {if(this.drag.active || editing && Date.now()<this.ignoreStickerTapUntil) {this.controller.stopEditing();this.editing=false;return;}this.editing=editing;this.vm.changeSelection(this.selectionStart,this.selectionEnd,editing);if(editing) {this.pendingPanel='';this.vm.chatPanel='';}})
        .onContentScroll(()=>{++this.ownScrollEpoch;})
      ChatTextDecorations({text:this.vm.ownText,marks:this.vm.ownTextMarks,ink:this.bodyInk(true),layoutKey:this.vm.version+':'+this.ownScrollEpoch+':'+this.bodyFont(true)+':'+this.compact(),rects:(start:number,end:number)=>this.ownRects(start,end)})
      }.layoutWeight(1).width('100%').constraintSize({minHeight:0}).clip(true)

    }.width('100%').height('100%').padding({left:this.compact()?9:18,right:(this.compact()?9:18)+(this.penVisible()?54:0),top:this.compact()?9:18,bottom:this.compact()?9:18})
    }.width('100%').layoutWeight(1).constraintSize({minHeight:0}).borderRadius(0).backgroundColor(this.cardColor(true))
      .onAreaChange((_old: Area, area: Area) => { const rect: StickerRect = { x: Number(area.globalPosition.x), y: Number(area.globalPosition.y), width: Number(area.width), height: Number(area.height) }; if (rect.x !== this.ownRect.x || rect.y !== this.ownRect.y || rect.width !== this.ownRect.width || rect.height !== this.ownRect.height) { this.ownRect = rect; } })
  }
  @Builder
  composeTools() {
      Row({ space: 5 }) {
        Button() { Image($rawfile('chat-icons/smile.svg')).width(24).height(24).objectFit(ImageFit.Contain).accessibilityLevel('no') }
          .id('chat-emoji-toggle').width(44).height(44).padding(0).backgroundColor(this.vm.chatPanel === 'emoji' || this.vm.chatPanel === 'stickers' ? '#E4DCF8' : Color.Transparent).borderRadius(13)
          .accessibilityText(this.vm.chatPanel === 'emoji' || this.vm.chatPanel === 'stickers' ? '收起表情和贴纸' : '打开表情和贴纸').onClick(() => { if (this.vm.chatPanel === 'stickers') { this.closePanel(); } else { this.toggle('emoji'); } })
        Button(){Image($rawfile('chat-icons/pen.svg')).width(24).height(24).objectFit(ImageFit.Contain)}.id('chat-pen-toggle').width(44).height(44).padding(0).backgroundColor(this.penOpen?'#EDE5F5':Color.Transparent).borderRadius(12).focusOnTouch(false).accessibilityText('文字画笔').enabled(!this.vm.sending&&!this.vm.composing&&!this.vm.ownSent).onClick(()=>{this.penOpen=!(this.penOpen||!this.penDismissed&&this.editing&&this.vm.ownSelection.end>this.vm.ownSelection.start);this.penDismissed=!this.penOpen;})
        Button() {
          Stack() {
            Image($r('app.media.typair_ui_gamepad')).width(24).height(24).accessibilityLevel('no')
            if (this.vm.peerChallengeUnread) {
              Circle().width(6).height(6).fill(Paper.purple).align(Alignment.TopEnd).margin({ top: 7, right: 8 }).accessibilityLevel('no')
            }
          }.width(44).height(44)
        }
          .id('chat-challenge').width(44).height(44).padding(0).backgroundColor(Color.Transparent)
          .accessibilityText(this.vm.peerChallengeUnread ? '对方在扩写，去扩写' : this.vm.challengeGame?.invited ? '扩写邀请' : this.vm.challengeGame ? '回到扩写' : '一起扩写')
          .enabled(!this.vm.challengeBusy && (!!this.vm.peerChallengeVisit || (this.vm.challengeReady && (this.vm.bothPresent || !!this.vm.challengeGame))))
          .onClick(() => { this.openChallenge(); })
        Button() { Image($rawfile('chat-icons/plus.svg')).width(24).height(24).objectFit(ImageFit.Contain).accessibilityLevel('no') }
          .id('chat-more').width(44).height(44).padding(0).backgroundColor(this.vm.chatPanel === 'more' ? '#E4DCF8' : Color.Transparent).borderRadius(13)
          .accessibilityText(this.vm.chatPanel === 'more' ? '收起更多聊天功能' : '更多聊天功能').onClick(() => { this.toggle('more'); })
        Blank()
        Button('发送 ↗').id('chat-send').height(44).fontSize(14).fontColor(Color.White).backgroundColor(PURPLE).borderRadius(13).focusOnTouch(false)
          .enabled(this.sendable() && !this.vm.composing).onClick(() => {this.run(async () => {const pending=this.vm.send();this.selectionStart=this.vm.ownText.length;this.selectionEnd=this.selectionStart;this.controller.caretPosition(this.selectionEnd);await pending;});})
      }.width('100%').height(44).padding({left:9,right:9})
  }
  @Builder
  penTools() {
    Scroll(){Column({space:4}) {
      Button('×').id('pen-close').height(this.penSize()).width(36).padding(0).backgroundColor(Color.Transparent).fontSize(20).fontColor(MUTED).focusOnTouch(false).accessibilityText('收起画笔').onClick(()=>{this.closePen();})
      Button('◐').id('pen-highlight-yellow').fontSize(21).fontColor('#C8AD48').backgroundColor('#F9F0CB').width(36).height(this.penSize()).padding(0).borderRadius(20).focusOnTouch(false).accessibilityText('淡黄荧光笔').enabled(this.vm.ownSelection.end>this.vm.ownSelection.start).onClick(()=>{this.mark('highlight','yellow');})
      Button('◐').id('pen-highlight-purple').fontSize(21).fontColor('#AB8ACD').backgroundColor('#EFE4F7').width(36).height(this.penSize()).padding(0).borderRadius(20).focusOnTouch(false).accessibilityText('浅紫荧光笔').enabled(this.vm.ownSelection.end>this.vm.ownSelection.start).onClick(()=>{this.mark('highlight','purple');})
      Button('◐').id('pen-highlight-green').fontSize(21).fontColor('#81A786').backgroundColor('#E5F0E4').width(36).height(this.penSize()).padding(0).borderRadius(20).focusOnTouch(false).accessibilityText('浅绿荧光笔').enabled(this.vm.ownSelection.end>this.vm.ownSelection.start).onClick(()=>{this.mark('highlight','green');})
      Divider().width(26).color('#E4DAE8')
      Button('划线').id('pen-underline').fontSize(12).width(36).height(this.penSize()).padding(0).fontColor(PURPLE).backgroundColor('#F1EBF4').borderRadius(18).focusOnTouch(false).accessibilityText('手绘下划线').enabled(this.vm.ownSelection.end>this.vm.ownSelection.start).onClick(()=>{this.mark('underline');})
      Button('圈词').id('pen-circle').fontSize(12).width(36).height(this.penSize()).padding(0).fontColor(PURPLE).backgroundColor('#F1EBF4').borderRadius(18).focusOnTouch(false).accessibilityText('圈住文字').enabled(this.vm.ownSelection.end>this.vm.ownSelection.start).onClick(()=>{this.mark('circle');})
      Button('划掉').id('pen-strike').fontSize(12).width(36).height(this.penSize()).padding(0).fontColor(PURPLE).backgroundColor('#F1EBF4').borderRadius(18).focusOnTouch(false).accessibilityText('主动划掉').enabled(this.vm.ownSelection.end>this.vm.ownSelection.start).onClick(()=>{this.mark('strike');})
      Divider().width(26).color('#E4DAE8')
      Button('↶').id('pen-undo').fontSize(22).height(this.penSize()).width(36).padding(0).fontColor(PURPLE).backgroundColor(Color.Transparent).focusOnTouch(false).accessibilityText('撤销画笔').enabled(this.vm.markUndoAvailable).onClick(()=>{this.vm.undoTextMark();})
      Button('清除').id('pen-clear').fontSize(12).width(36).height(this.penSize()).padding(0).fontColor(MUTED).backgroundColor('#F1EBF4').borderRadius(18).focusOnTouch(false).accessibilityText('清除选中文字的标记').enabled(this.vm.ownSelection.end>this.vm.ownSelection.start).onClick(()=>{this.mark('clear');})
      Button('Aa').fontSize(12).width(36).height(this.penSize()).padding(0).fontColor(PURPLE).backgroundColor(Color.Transparent).focusOnTouch(false).accessibilityText('字迹与阅读').onClick(()=>{this.closePen();this.toggle('writing');})
    }.width('100%').padding({top:6,bottom:6})}.id('writing-pen-rail').width(48).height(this.penHeight()).scrollBar(BarState.Off).backgroundColor('#FCFAF6').border({width:1,color:'#E4DAE8'}).borderRadius(24).shadow({radius:8,color:'#185F4875',offsetY:3}).clip(true).accessibilityText('文字画笔工具栏，上下滑动可查看全部工具')
  }
  @Builder
  writingSettings() {
    Column({space:7}) {
      Row() {Text('字迹与阅读').fontSize(14).fontColor(INK).layoutWeight(1);this.panelClose()}.width('100%')
      Scroll() {Column({space:9}) {
        Text('我的字迹').fontSize(12).fontColor(MUTED).width('100%')
        Row({space:5}) {
          StickerCategoryTab({label:'温柔手写',category:'writer-hand',selected:(this.vm.chatPreferences.writerFont || 'hand')==='hand',onChoose:() => {this.appearance('hand',this.vm.chatPreferences.writerInk || 'purple',this.vm.chatPreferences.readerFont || 'original');}})
          StickerCategoryTab({label:'清晰黑体',category:'writer-clear',selected:this.vm.chatPreferences.writerFont==='clear',onChoose:() => {this.appearance('clear',this.vm.chatPreferences.writerInk || 'purple',this.vm.chatPreferences.readerFont || 'original');}})
          StickerCategoryTab({label:'书页宋体',category:'writer-book',selected:this.vm.chatPreferences.writerFont==='book',onChoose:() => {this.appearance('book',this.vm.chatPreferences.writerInk || 'purple',this.vm.chatPreferences.readerFont || 'original');}})
        }.width('100%')
        Text('我的墨色').fontSize(12).fontColor(MUTED).width('100%')
        Row({space:5}) {
          StickerCategoryTab({label:'墨紫',category:'ink-purple',selected:(this.vm.chatPreferences.writerInk || 'purple')==='purple',onChoose:() => {this.appearance(this.vm.chatPreferences.writerFont || 'hand','purple',this.vm.chatPreferences.readerFont || 'original');}})
          StickerCategoryTab({label:'雾蓝',category:'ink-blue',selected:this.vm.chatPreferences.writerInk==='blue',onChoose:() => {this.appearance(this.vm.chatPreferences.writerFont || 'hand','blue',this.vm.chatPreferences.readerFont || 'original');}})
          StickerCategoryTab({label:'暖灰',category:'ink-gray',selected:this.vm.chatPreferences.writerInk==='gray',onChoose:() => {this.appearance(this.vm.chatPreferences.writerFont || 'hand','gray',this.vm.chatPreferences.readerFont || 'original');}})
        }.width('100%')
        Text('我这边的阅读字体').fontSize(12).fontColor(MUTED).width('100%')
        Row({space:5}) {
          StickerCategoryTab({label:'各自字迹',category:'reader-original',selected:(this.vm.chatPreferences.readerFont || 'original')==='original',onChoose:() => {this.appearance(this.vm.chatPreferences.writerFont || 'hand',this.vm.chatPreferences.writerInk || 'purple','original');}})
          StickerCategoryTab({label:'统一黑体',category:'reader-clear',selected:this.vm.chatPreferences.readerFont==='clear',onChoose:() => {this.appearance(this.vm.chatPreferences.writerFont || 'hand',this.vm.chatPreferences.writerInk || 'purple','clear');}})
        }.width('100%')
        Row({space:5}) {
          StickerCategoryTab({label:'统一手写',category:'reader-hand',selected:this.vm.chatPreferences.readerFont==='hand',onChoose:() => {this.appearance(this.vm.chatPreferences.writerFont || 'hand',this.vm.chatPreferences.writerInk || 'purple','hand');}})
          StickerCategoryTab({label:'统一宋体',category:'reader-book',selected:this.vm.chatPreferences.readerFont==='book',onChoose:() => {this.appearance(this.vm.chatPreferences.writerFont || 'hand',this.vm.chatPreferences.writerInk || 'purple','book');}})
        }.width('100%')
        Row(){Text('表情轻触感').fontSize(12).fontColor(MUTED).layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.vm.chatPreferences.stickerHaptics!==false}).onChange((enabled:boolean)=>{this.run(async()=>{await this.vm.setStickerHaptics(enabled);});})}.width('100%')
        Text('字体已内置，可离线使用。霞鹜文楷 / Noto Serif SC · SIL OFL 1.1').fontSize(10).fontColor(MUTED).width('100%')
      }.width('100%')}.layoutWeight(1).width('100%').scrollBar(BarState.Auto)
    }.height(this.panelHeight(280)).width('100%')
  }
  @Builder
  stickers() {
    Column({ space: 6 }) {
      Row({ space: 5 }) {
        StickerCategoryTab({ label: '软糯果冻', category: 'jelly', selected: this.stickerCategory === 'jelly', onChoose: () => { this.choosePack('jelly'); } })
        StickerCategoryTab({ label: '手绘涂鸦', category: 'doodle', selected: this.stickerCategory === 'doodle', onChoose: () => { this.choosePack('doodle'); } })
        Blank()
        this.panelClose()
      }.width('100%')
      Grid() {
        ForEach(this.visibleStickers, (entry: StickerEntry) => { GridItem() {
          Button() { Column({ space: 1 }) {
            Image($rawfile(stickerThumbnail(entry.id))).width(76).height(76).objectFit(ImageFit.Contain).draggable(false)
            Text(`${this.vm.chatPreferences.favoriteStickers.includes(entry.id) ? '★ ' : ''}${entry.label}`).fontSize(11).fontColor(MUTED)
          } }.width('100%').height(100).padding(0).backgroundColor(Color.Transparent).borderRadius(12).accessibilityText(`预览${entry.label}`).onClick(() => { this.stickerTap(entry.id); })
            .gesture(LongPressGesture({ duration: 380 }).onAction((event: GestureEvent) => { this.startStickerDrag(entry.id, event); }))
        } }, (entry: StickerEntry) => entry.id)
      }.columnsTemplate('1fr 1fr 1fr').rowsGap(5).layoutWeight(1).constraintSize({ minHeight: 40 }).width('100%')
      if (this.stickerHeight() >= 230) { Text('点按预览或直接送出 · 长按拖动').fontSize(10).fontColor(MUTED) }
    }.width('100%').height(this.stickerHeight()).transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: 60 })).animation({ duration: this.vm.motionAllowed() ? 160 : 0 }))
  }
  @Builder
  stickerPreview() {
    Column({ space: 6 }) {
      Row() { Text(stickerLabel(this.selectedSticker)).fontSize(13).fontColor(MUTED).layoutWeight(1); this.chip('‹ 表情', () => { this.vm.chatPanel = 'stickers'; }); this.panelClose() }.width('100%')
      Scroll() { Column({ space: 8 }) {
        Image($rawfile(`stickers/${stickerFile(this.selectedSticker)}`)).width(132).height(132).objectFit(ImageFit.Contain).draggable(false).gesture(LongPressGesture({ duration: 380 }).onAction((event: GestureEvent) => { this.startStickerDrag(this.selectedSticker, event); }))
        if(this.vm.current?.type!=='room') {Row({ space: 7 }) { this.chip(this.vm.chatPreferences.favoriteStickers.includes(this.selectedSticker) ? '★ 已收藏' : '☆ 收藏', () => { this.run(async () => { await this.vm.favoriteSticker(this.selectedSticker); }); }) }}
        Row({ space: 7 }) { this.chip('直接送出',()=>{const id=this.selectedSticker;this.vm.chatPanel='';const point=this.safePoint(false)||{x:.6,y:.6};point.target='recipient';this.haptic();this.run(async()=>{await this.vm.placeSticker(id,point);});},true);this.chip('添加说明', () => { this.vm.selectSticker(this.selectedSticker); }) }
        Text('长按贴纸拖到对方区域，松手发送；或使用贴纸后添加说明。').fontSize(11).fontColor(MUTED).lineHeight(18)
      }.width('100%').padding({ bottom: 9 }) }.layoutWeight(1).width('100%').align(Alignment.TopStart)
    }.width('100%').height(this.panelHeight(300))
  }
  @Builder
  tool(label: string, icon: string, action: () => void) {
    Button() { Column({space:7}) {
      Stack() {Image($rawfile(`chat-icons/${icon}.svg`)).width(26).height(26).objectFit(ImageFit.Contain)}.width(this.availableHeight<420?42:54).height(this.availableHeight<420?42:54).backgroundColor('#F2ECF4').borderRadius(16)
      Text(label).fontSize(12).fontColor('#625B6E')
    } }.layoutWeight(1).height(this.availableHeight<420?68:86).padding(0).backgroundColor(Color.Transparent).accessibilityText(label).onClick(action)
  }
  @Builder
  more() {
    Column({space:8}) {
      Row() {
        Text('聊天工具').fontSize(12).fontColor(MUTED).layoutWeight(1)
        Button(this.vm.shareDraft ? '自己先写' : '恢复共享').fontSize(12).height(36).backgroundColor(Color.Transparent)
          .fontColor(PURPLE).onClick(() => { this.run(async () => { await this.vm.setDraftSharing(!this.vm.shareDraft); }); })
        this.panelClose()
      }.width('100%')
      Row({space:8}) {
        this.tool('图片','photo',() => {this.run(async () => {await this.chooseImage();});})
        this.tool('拍摄','camera',() => {this.run(async () => {await this.chooseImage(true);});})
        this.tool('位置','location',() => {this.run(async () => {await this.locate();});})
        this.tool('语音','voice',() => {this.run(async () => {await this.beginVoice();});})
      }.width('100%')
    }.width('100%').height(this.availableHeight<420?110:150)
  }
  @Builder
  locationPreview() {
    Column({space:8}) {
      Row() {Text('发送位置').fontSize(13).fontColor(INK).layoutWeight(1);this.panelClose()}.width('100%')
      if(this.locating) {Row({space:8}) {LoadingProgress().width(24).height(24).color(PURPLE);Text('正在获取当前位置…').fontSize(12).fontColor(MUTED)}}
      if(this.locationPoint) {
        Row({space:9}) {Image($rawfile('chat-icons/location.svg')).width(28).height(28);Column({space:3}) {Text('我的位置').fontSize(14).fontColor(INK);Text(`${this.locationPoint.latitude.toFixed(5)}, ${this.locationPoint.longitude.toFixed(5)}`).fontSize(12).fontColor(MUTED)}.alignItems(HorizontalAlign.Start);Blank()}.width('100%')
        Button(this.locationSending?'发送中…':'发送位置').height(38).width('100%').backgroundColor(PURPLE).fontColor(Color.White).enabled(!this.locationSending).onClick(() => {this.run(async () => {await this.sendPoint();});})
      }
      if(this.locationError) {Text(this.locationError).fontSize(12).fontColor('#A85871');if(!this.locationPoint) {this.chip('重新定位',() => {this.run(async () => {await this.locate();});});}}
    }.width('100%').height(Math.max(112,this.panelHeight(180)))
  }
  @Builder
  preview() {
    Column({ space: 9 }) {
      if (this.imagePreview) { Image(this.imagePreview).height(115).width('100%').objectFit(ImageFit.Contain).borderRadius(12) }
      if (this.voice.recording) { Text(`● 正在录音 ${this.voice.seconds}″ / 60″`).fontSize(17).fontColor(PURPLE); this.chip('结束录音', () => { this.run(async () => { await this.voice.finish(); }); }) }
      if (this.voice.draft) { Text(`语音预览 ${Math.max(1, Math.round((this.voice.draft.byteLength - 44) / 32000))}″`).fontSize(15).fontColor(INK); this.chip(this.voice.playingId === 'draft' ? '停止试听' : '试听', () => { if (this.voice.playingId === 'draft') { this.voice.stopPlayback(); } else if (this.voice.draft) { this.voice.play(this.voice.draft, 'draft').catch((error: Error) => { if (this.vm.isActive()) { this.vm.error = error.message; } }); } }) }
      Row({ space: 9 }) { this.chip('取消', () => { this.cancelPreview(); }); if (!this.voice.recording) { this.chip(this.loading ? '正在处理…' : '添加到待发送区', () => { this.run(async () => { await this.addPreview(); }); }, true) } }
      Text('可添加说明，点击发送后才会发给对方').fontSize(10).fontColor(MUTED)
    }.width('100%').padding(10).backgroundColor('#F4F0FC').borderRadius(15)
      .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: 6 })).animation({ duration: this.vm.motionAllowed() ? 140 : 0, curve: Curve.EaseOut }))
  }
  build() {
    Stack({alignContent:Alignment.TopStart}) {
    if (this.vm.challengeOpen && this.vm.challengeGame) {
      SentenceChallengePanel({vm:this.vm,completed:this.vm.challengeCompleted,
        workCount:this.vm.challengeWorkCount,compact:this.keyboardHeight > 0})
    } else {
    Column({ space: 9 }) {
      if (this.showPeer()) { this.participant() }
      ChatPresenceSeam({
        present: this.vm.connected && this.vm.bothPresent && this.vm.current?.status === 'active' && !!this.vm.current?.peer && !this.vm.roomShield,
        reduced: !this.vm.motionAllowed()
      })
      this.composer()
      this.composeTools()

      if (this.imageDraft || this.voice.recording || this.voice.draft) { this.preview() }
      else if (this.keyboardHeight===0 && this.vm.chatPanel === 'emoji') { this.stickers() }
      else if (this.keyboardHeight===0 && this.vm.chatPanel === 'stickers') { this.stickers() }
      else if (this.keyboardHeight===0 && this.vm.chatPanel === 'sticker-preview') { this.stickerPreview() }
      else if (this.keyboardHeight===0 && this.vm.chatPanel === 'more') { this.more() }
      else if (this.keyboardHeight===0 && this.vm.chatPanel === 'writing') {this.writingSettings()}
      else if (this.keyboardHeight===0 && this.vm.chatPanel === 'location') {this.locationPreview()}
    }.width('100%').height('100%').padding({left:16,right:16,top:4,bottom:8}).backgroundColor('#FCFAF6')
      .onAreaChange((_old: Area, area: Area) => { const height = Math.round(Number(area.height)); if (Math.abs(height - this.availableHeight) > 1) { this.availableHeight = height; }this.sceneRect={x:Number(area.globalPosition.x),y:Number(area.globalPosition.y),width:Number(area.width),height:Number(area.height)}; })
    if(this.vm.placementError) {Row({space:6}) {Text('贴纸未确认，草稿已保留').fontSize(11).fontColor(MUTED).layoutWeight(1);this.chip('重试贴纸',() => {this.run(async () => {await this.vm.retryPlacedSticker();});});this.chip('取消',() => {this.vm.cancelPlacedSticker();})}.width('92%').backgroundColor('#FCFAF6').borderRadius(9).align(Alignment.Bottom).margin({bottom:62})}
    if(this.penVisible()){Column(){this.penTools()}.width(48).height(this.penHeight()).position({x:this.sceneRect.width-60,y:Math.max(4,(this.availableHeight-60-this.penHeight())/2)})}
    if(this.drag.active&&this.drag.valid){Image($rawfile(`stickers/${stickerFile(this.drag.stickerId)}`)).width(56).height(56).objectFit(ImageFit.Contain).opacity(.24).position({x:stickerFrame(this.stage(this.drag.point.target==='sender'),this.drag.point).x-this.sceneRect.x+stickerFrame(this.stage(this.drag.point.target==='sender'),this.drag.point).width/2-28,y:stickerFrame(this.stage(this.drag.point.target==='sender'),this.drag.point).y-this.sceneRect.y+stickerFrame(this.stage(this.drag.point.target==='sender'),this.drag.point).height/2-28}).hitTestBehavior(HitTestMode.None)}
    ForEach(this.vm.stickerMoments,(moment:StickerMoment)=>{ChatStickerMoment({vm:this.vm,moment,busy:moment.busy,retryAction:moment.retryAction,collision:moment.collision,caught:moment.caught,scene:this.sceneRect,destination:this.momentFrame(moment),origin:moment.fromOwn?this.ownRect:this.peerRect,onReturn:(key:string,event:GestureEvent)=>{this.returnMoment(key,event);},onHaptic:()=>{this.haptic();}})},(moment:StickerMoment)=>moment.key)
    PaperStars({interactions:this.vm.samePage,serial:this.vm.samePage.knockSerial,allowed:this.starsVisible(),reduced:!this.vm.motionAllowed(),conversationId:this.vm.current?.id || '',peer:this.peerRect,own:this.ownRect,scene:this.sceneRect})
    if(this.drag.active && this.drag.stickerId.startsWith('jelly-') && this.vm.motionAllowed()) {ChatStickerTrace({points:this.drag.trace,widthValue:this.sceneRect.width,heightValue:this.sceneRect.height})}
    }
    }.width('100%').layoutWeight(1)
      .onDragEnter((event: DragEvent) => {this.moveSticker(event);})
      .onDragMove((event: DragEvent) => {this.moveSticker(event);})
      .onDragLeave(() => {this.drag.valid=false;})
      .onDrop((event: DragEvent) => {this.dropSticker(event);})
  }
}
