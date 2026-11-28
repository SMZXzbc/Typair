import {ChatWritingText} from './ChatWritingText';
import { ChatStore } from '../model/ChatStore';
import { Message, ChatMedia } from '../model/Models';
import { Paper } from '../model/PaperTheme';
import { historyImageSize, historyTextRuns, HistoryTextRun } from '../model/HistoryPaper';
import { writingStyle, writingFamily } from '../model/WritingCore';
import { ChatImage } from './ChatMessage';
import { chatMedia } from '../model/ChatMediaStore';
import { chatVoice, ChatVoice } from '../network/ChatVoice';
import { openLocation } from '../network/ChatLocation';
import { ownSticker, stickerFile, stickerLabel } from '../model/ChatCatalog';
import { pasteboard } from '@kit.BasicServicesKit';

@Component
export struct HistoryEntry {
  @ObjectLink vm: ChatStore;
  @Prop message: Message;
  @Prop own: boolean = false;
  @Prop query: string = '';
  @State voice: ChatVoice = chatVoice;
  private font(): string {return writingFamily(this.vm.chatPreferences.readerFont && this.vm.chatPreferences.readerFont!=='original' ? this.vm.chatPreferences.readerFont : writingStyle(this.message.writingStyle || null).font);}
  private play(media: ChatMedia): void {
    if(this.voice.playingId===media.id) {this.voice.stopPlayback();return;}
    const owner=this.vm.user?.id,epoch=this.vm.chatMediaEpoch;
    this.vm.action(async () => {const bytes=await this.vm.chatBinary(media.id);if(owner===this.vm.user?.id && epoch===this.vm.chatMediaEpoch && this.vm.page==='history') {await this.voice.play(bytes,media.id);}});
  }
  @Builder
  messageMenu() {
    Menu() {
      if(!this.own){MenuItem({content:this.vm.current?.type==='room'?'举报与拉黑':'举报此条消息'}).onClick(()=>{this.vm.safety.report(this.vm.current?.peer || null,this.vm.current?.id || '',this.vm.current?.type==='room',this.message.id);})}
      if(this.vm.current?.type!=='room'&&this.message.text) {MenuItem({content:'复制文字'}).onClick(() => {pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN,this.message.text)).catch(() => {this.vm.notice='暂时无法复制，请重试';});})}
      if(this.vm.current?.status==='active') {
        if(this.vm.current?.type!=='room'&&this.message.stickerId && ownSticker(this.message.stickerId)) {MenuItem({content:this.vm.chatPreferences.favoriteStickers.includes(this.message.stickerId)?'取消收藏贴纸':'收藏贴纸'}).onClick(() => {this.vm.action(async () => {await this.vm.favoriteSticker(this.message.stickerId || '');});})}
      }
    }
  }
  build() {
    Column({space:9}) {
      if(this.message.stickerId) {
        Image($rawfile(`stickers/${stickerFile(this.message.stickerId)}`)).width(100).height(100).objectFit(ImageFit.Contain).draggable(false).accessibilityText(`贴纸 ${stickerLabel(this.message.stickerId)}`)
      }
      if(this.message.kind==='image') {
        ForEach(this.message.media || [],(media: ChatMedia,index: number) => {
          ChatImage({mediaId:media.id,epoch:this.vm.chatMediaEpoch,edge:220,displayWidth:historyImageSize(media).width,displayHeight:historyImageSize(media).height})
            .onClick(() => {this.vm.action(async () => {await chatMedia.open((this.message.media || []).map((item: ChatMedia) => item.id),index);});})
        },(media: ChatMedia) => media.id)
      }
      if(this.message.kind==='voice') {
        ForEach(this.message.media || [],(media: ChatMedia) => {
          Button() {Row({space:9}) {
            Text(this.voice.playingId===media.id?'Ⅱ':'▷').fontSize(19).fontColor(Paper.purple)
            Row({space:3}) {ForEach([7,13,9,17,11,6,14,9,5],(height: number,index: number) => {Blank().width(2).height(height).borderRadius(1).backgroundColor(Paper.purple)},(_height: number,index: number) => index.toString())}.height(20)
            Text(`${Math.max(1,Math.round(media.durationMs/1000))}″`).fontSize(12).fontColor(Paper.muted)
          }.padding({left:12,right:12})}.height(44).backgroundColor(Paper.field).borderRadius(12).accessibilityText(this.voice.playingId===media.id?'停止播放语音':'播放语音').onClick(() => {this.play(media);})
        },(media: ChatMedia) => media.id)
      }
      if(this.message.location) {
        Button() {Row({space:8}) {Image($rawfile('chat-icons/location.svg')).width(23).height(23);Column({space:4}) {Text(this.message.location.label).fontSize(14).fontColor(Paper.ink);Text(`${this.message.location.latitude.toFixed(5)}, ${this.message.location.longitude.toFixed(5)}`).fontSize(11).fontColor(Paper.muted).copyOption(CopyOptions.InApp)}.alignItems(HorizontalAlign.Start)}.padding(12)}
          .backgroundColor(Paper.field).borderRadius(12).onClick(() => {if(this.vm.context && this.message.location) {openLocation(this.vm.context,this.message.location).catch(() => {this.vm.notice='未能打开地图，可复制经纬度查看';});}})
      }
      if(this.message.text) {
        ChatWritingText({text:this.message.text,marks:this.message.textMarks||[],query:this.query,font:this.vm.chatPreferences.readerFont&&this.vm.chatPreferences.readerFont!=='original'?this.vm.chatPreferences.readerFont:writingStyle(this.message.writingStyle||null).font,fontSizeValue:21,lineHeightValue:33,ink:this.own?Paper.purple:Paper.ink,alignText:this.own?TextAlign.End:TextAlign.Start,reduced:!this.vm.motionAllowed()})
      }
      if(this.message.reference) {Text(this.message.reference.available ? `引用 · ${this.message.reference.label}\n${this.message.reference.text}` : '引用内容已删除或不可访问').fontSize(12).fontColor(Paper.muted).maxLines(3).constraintSize({maxWidth:'100%'}).padding({left:9,right:9}).border({width:{left:1},color:Paper.line})}
      if(this.message.stickerInteractions?.some((i)=>i.action==='return'||i.action==='catch')) {Text(this.message.stickerInteractions?.some((i)=>i.action==='return')?'已回送 ♡':'已接住 ♡').fontSize(11).fontColor('#9181A4')}
    }.width('100%').alignItems(this.own?HorizontalAlign.End:HorizontalAlign.Start)
      .bindContextMenu(this.messageMenu,ResponseType.LongPress,{preview:MenuPreviewMode.NONE})
  }
}
