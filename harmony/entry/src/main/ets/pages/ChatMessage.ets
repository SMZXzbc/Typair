import {ChatWritingText} from './ChatWritingText';
import { ImageLease } from '../model/ImageCache';
import { ZoomImage } from './ZoomImage';
import { openLocation } from '../network/ChatLocation';
import { image } from '@kit.ImageKit';
import { chat, ChatStore } from '../model/ChatStore';
import { Message, ChatMedia } from '../model/Models';
import { chatMedia, ChatMediaStore } from '../model/ChatMediaStore';
import { chatVoice, ChatVoice } from '../network/ChatVoice';
import { ownSticker, stickerFile, stickerLabel } from '../model/ChatCatalog';

@Component
export struct ChatImage {
  @Prop @Watch('load') mediaId: string = '';
  @Prop @Watch('load') epoch: number = 0;
  @Prop edge: number = 108;
  @Prop displayWidth: number = 0;
  @Prop displayHeight: number = 0;
  @State pixel: image.PixelMap | null = null;
  @State failed: boolean = false;
  private sequence: number = 0;
  private lease: ImageLease | null = null;
  aboutToAppear(): void { this.load(); }
  aboutToDisappear(): void { ++this.sequence; this.pixel = null; this.lease?.release(); this.lease = null; }
  private load(): void {
    const sequence = ++this.sequence; this.pixel = null; this.lease?.release(); this.lease = null; this.failed = false;
    if (!this.mediaId) { return; }
    chatMedia.acquireMedia(this.mediaId, Math.ceil(this.getUIContext().vp2px(this.edge))).then((lease: ImageLease) => { if (sequence === this.sequence) { this.lease = lease; this.pixel = lease.pixel; } else { lease.release(); } })
      .catch(() => { if (sequence === this.sequence) { this.failed = true; } });
  }
  build() {
    Stack() {
      if (this.pixel) { Image(this.pixel).width('100%').height('100%').objectFit(this.displayWidth>0?ImageFit.Contain:ImageFit.Cover) }
      else { Text(this.failed ? '图片不可用\n点按重试' : '图片加载中…').fontSize(12).fontColor('#827A9D').textAlign(TextAlign.Center).onClick(() => { this.load(); }) }
    }.width(this.displayWidth || this.edge).height(this.displayHeight || this.edge).backgroundColor('#F2EEF2').borderRadius(12).clip(true)
  }
}

@Component
export struct ChatMessage {
  @ObjectLink vm: ChatStore;
  @Prop message: Message;
  @Prop compact: boolean = false;
  @Prop hideSticker: boolean = false;
  @State voice: ChatVoice = chatVoice;
  private media(): ChatMedia[] { return this.message.media || []; }
  private play(media: ChatMedia): void {
    if (this.voice.playingId === media.id) { this.voice.stopPlayback(); return; }
    const owner = this.vm.user?.id; const epoch = this.vm.chatMediaEpoch;
    const task = async (): Promise<void> => {
      const bytes = await this.vm.chatBinary(media.id);
      if (owner !== this.vm.user?.id || epoch !== this.vm.chatMediaEpoch) { return; }
      await this.voice.play(bytes, media.id);
    };
    task().catch((error: Error) => { if (owner === this.vm.user?.id && epoch === this.vm.chatMediaEpoch) { this.vm.error = error.message; } });
  }
  build() {
    Column({ space: 8 }) {
      if (this.message.stickerId && !this.hideSticker) {
        Image($rawfile(`stickers/${stickerFile(this.message.stickerId)}`)).width(this.compact ? 96 : 144).height(this.compact ? 96 : 144).objectFit(ImageFit.Contain)
          .accessibilityText(`贴纸 ${stickerLabel(this.message.stickerId)}`)
      }
      if (this.message.kind === 'image') {
        Flex({ wrap: FlexWrap.Wrap }) {
          ForEach(this.media(), (media: ChatMedia, index: number) => {
            ChatImage({ mediaId: media.id, epoch: this.vm.chatMediaEpoch, edge: this.compact ? 90 : 108 })
              .margin({ right: 5, bottom: 5 }).onClick(() => { this.vm.action(async () => { await chatMedia.open(this.media().map((item: ChatMedia) => item.id), index); }); })
          }, (media: ChatMedia) => media.id)
        }.width('100%')
      }
      if (this.message.kind === 'voice') {
        ForEach(this.media(), (media: ChatMedia) => {
          Button(`${this.voice.playingId === media.id ? '■ 停止' : '▶ 播放语音'}  ${Math.max(1, Math.round(media.durationMs / 1000))}″`)
            .fontSize(15).fontColor('#6655BD').backgroundColor('#E9E2FA').height(44).borderRadius(12).onClick(() => { this.play(media); })
        }, (media: ChatMedia) => media.id)
      }
      if (this.message.location) {
        Button() { Column({space:7}) {
          Row({space:9}) { Image($rawfile('chat-icons/location.svg')).width(25).height(25); Text(this.message.location.label).fontSize(16).fontColor('#36313C').layoutWeight(1) }.width('100%')
          Text(`${this.message.location.latitude.toFixed(5)}, ${this.message.location.longitude.toFixed(5)}`).fontSize(12).fontColor('#807789').width('100%').copyOption(CopyOptions.InApp)
          Text('查看位置').fontSize(11).fontColor('#7563AE').width('100%')
        }.padding(14).width('100%') }.backgroundColor('#F1EBF4').borderRadius(14).width('100%').accessibilityText('在地图中查看位置')
          .onClick(() => { if(this.vm.context && this.message.location) {openLocation(this.vm.context,this.message.location).catch(() => {this.vm.notice='未能打开地图，可复制经纬度查看';});} })
      }
      if (this.message.text) { ChatWritingText({text:this.message.text,marks:this.message.textMarks||[],font:this.message.writingStyle?.font||'hand',fontSizeValue:this.compact?17:20,lineHeightValue:this.compact?25:30,ink:'#29283B',reduced:!this.vm.motionAllowed()})
        }
      if (this.message.reference) { Text(this.message.reference.available ? `引用 · ${this.message.reference.label}\n${this.message.reference.text}` : '引用内容已删除或不可访问').fontSize(12).lineHeight(19).fontColor('#827A9D').width('100%').padding(9).backgroundColor('#F0ECF8').borderRadius(10) }
      if (this.vm.current?.status === 'active' && this.message.stickerId && ownSticker(this.message.stickerId)) {
        Text(this.vm.chatPreferences.favoriteStickers.includes(this.message.stickerId) ? '★ 已收藏' : '☆ 收藏').fontSize(11).fontColor('#827A9D').onClick(() => { this.vm.action(async () => { await this.vm.favoriteSticker(this.message.stickerId || ''); }); })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}

@Component
export struct ChatGallery {
  @ObjectLink vm: ChatStore;
  @State gallery: ChatMediaStore = chatMedia;
  @State zoomStart: number = 1;
  @State panX: number = 0;
  @State panY: number = 0;
  build() {
    if (this.gallery.ids.length) {
      Stack() {
        Column().width('100%').height('100%').backgroundColor('#F01B172A')
        ZoomImage({ frame: this.gallery.frame, mediaKey: this.gallery.ids[this.gallery.index], onStep: (direction: number) => { this.gallery.open(this.gallery.ids, this.gallery.index + direction); } }).width('100%').height('100%').padding({ top: 76, bottom: 92 })
        Column() {
          Row() { Text(`${this.gallery.index + 1} / ${this.gallery.ids.length}`).fontColor(Color.White).layoutWeight(1); Button('关闭').backgroundColor('#704C425E').fontColor(Color.White).onClick(() => { this.gallery.close(); }) }.padding(20)
          Blank()
          if (this.gallery.loading) { LoadingProgress().width(36).height(36).color('#C2B3F4') }
          if (this.gallery.error) { Text(this.gallery.error).fontColor(Color.White); Button('重试').onClick(() => { this.vm.action(async () => { await this.gallery.open(this.gallery.ids, this.gallery.index); }); }) }
          Blank()
          Row({ space: 18 }) {
            Button('上一张').enabled(this.gallery.index > 0).onClick(() => { this.gallery.open(this.gallery.ids, this.gallery.index - 1); })
            Text('双击还原 · 双指缩放').fontSize(11).fontColor(Color.White)
            Button('下一张').enabled(this.gallery.index < this.gallery.ids.length - 1).onClick(() => { this.gallery.open(this.gallery.ids, this.gallery.index + 1); })
          }.padding(22)
        }.width('100%').height('100%')
      }.width('100%').height('100%').zIndex(20)
    }
  }
}
