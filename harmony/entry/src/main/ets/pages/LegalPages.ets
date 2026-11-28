import { Paper } from '../model/PaperTheme';
import { LegalStore } from '../model/LegalStore';
import { LegalDocument, LegalSection, LegalLink, LEGAL_DOCUMENTS, LEGAL_VERSION, LEGAL_DATE, LEGAL_EMAIL } from '../model/LegalContent';
import { pasteboard } from '@kit.BasicServicesKit';

@Component
export struct LegalReader {
  @Prop documentId:string='privacy';
  onClose:()=>void=()=>{};
  @State private notice:string='';
  private doc():LegalDocument{return LEGAL_DOCUMENTS.find((doc:LegalDocument)=>doc.id===this.documentId)||LEGAL_DOCUMENTS[0];}
  private copy(value:string):void{pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN,value)).then(()=>{this.notice='已复制';}).catch(()=>{this.notice='暂时无法复制';});}
  build(){
    Column(){
      Row(){Button('返回').height(44).backgroundColor(Color.Transparent).fontColor(Paper.purple).onClick(this.onClose);Text('隐私与协议').fontSize(18).fontColor(Paper.ink).layoutWeight(1);Button('复制联系邮箱').height(44).fontSize(11).backgroundColor(Color.Transparent).fontColor(Paper.purple).onClick(()=>{this.copy(LEGAL_EMAIL);})}.width('100%')
      Scroll(){Column({space:14}){
        Text(this.doc().title).fontSize(25).fontColor(Paper.ink).width('100%').margin({top:14})
        Text(`版本 ${LEGAL_VERSION} · ${LEGAL_DATE}`).fontSize(12).fontColor(Paper.muted).width('100%')
        Text(this.doc().intro).fontSize(14).fontColor(Paper.ink).lineHeight(25).width('100%').padding(15).backgroundColor(Paper.field).borderRadius(12)
        ForEach(this.doc().sections,(section:LegalSection)=>{
          Column({space:11}){
            Text(section.title).fontSize(17).fontColor(Paper.ink).fontWeight(FontWeight.Medium).width('100%')
            ForEach(section.paragraphs,(paragraph:string)=>{Text(paragraph).fontSize(14).fontColor(Paper.ink).lineHeight(25).width('100%').copyOption(CopyOptions.LocalDevice)},(paragraph:string)=>paragraph)
            if(section.links){ForEach(section.links,(link:LegalLink)=>{Button(`${link.label} · 复制链接`).fontSize(12).fontColor(Paper.purple).backgroundColor(Color.Transparent).height(44).onClick(()=>{this.copy(link.url);})},(link:LegalLink)=>link.url)}
          }.width('100%').margin({top:14})
        },(section:LegalSection)=>section.title)
        if(this.notice){Text(this.notice).fontSize(12).fontColor(Paper.purple).width('100%')}
        Text('运营者：示例运营者（个人运营）\n联系邮箱：operator@example.com\n后端存储地域：中国大陆北京').fontSize(12).fontColor(Paper.muted).lineHeight(23).width('100%').margin({top:20,bottom:30})
      }.width('100%').padding({left:22,right:22})}.layoutWeight(1).width('100%').scrollBar(BarState.Auto)
    }.width('100%').height('100%').backgroundColor(Paper.canvas)
  }
}

@Component
export struct ConsentPrompt {
  @ObjectLink policy: LegalStore;
  @Prop saving: boolean = false;
  onAccept: () => void = () => {};
  onCancel: () => void = () => {};

  @Builder
  link(label: string, id: string) {
    Button(label).fontSize(13).height(44).padding({ left: 4, right: 4 })
      .fontColor(Paper.purple).backgroundColor(Color.Transparent).enabled(!this.saving)
      .onClick(() => { this.policy.document = id; })
  }

  @Builder
  age(label: string, value: string) {
    Button(label, { type: ButtonType.Normal }).height(44).layoutWeight(1).fontSize(12).padding(4)
      .fontColor(this.policy.ageBand === value ? Paper.purple : Paper.ink)
      .backgroundColor(this.policy.ageBand === value ? Paper.field : Paper.card)
      .border({ width: 1, color: this.policy.ageBand === value ? Paper.purple : Paper.line }).borderRadius(8)
      .accessibilityText(this.policy.ageBand === value ? `${label}，已选择` : label).enabled(!this.saving)
      .onClick(() => { this.policy.ageBand = value; this.policy.error = ''; })
  }

  build() {
    Column({ space: 12 }) {
      Text('隐私政策与用户协议').fontSize(20).fontWeight(FontWeight.Bold).fontColor(Paper.ink).width('100%')
      Text('双方同页且开启共享输入时，未发送的文字也可能被对方看见。正式消息存入服务器。新建临时房间的内容仅在运行内存中暂存。')
        .fontSize(13).fontColor(Paper.ink).lineHeight(21).width('100%')
      Column({ space: 8 }) {
        Text('请如实选择年龄范围').fontSize(13).fontColor(Paper.ink).width('100%')
        Row({ space: 6 }) {
          this.age('已满18周岁', 'adult')
          this.age('14至17周岁', 'minor')
          this.age('未满14周岁', 'child')
        }.width('100%')
        if (this.policy.ageBand && this.policy.ageBand !== 'adult') {
          Text('未成年人须完成身份核验，不满14周岁还需监护人同意。核验通道暂未开通，目前无法注册或使用聊天服务。')
            .fontSize(12).fontColor(Paper.muted).lineHeight(20).width('100%')
        }
      }.width('100%')
      Column() {
        Row({ space: 5 }) {
          Checkbox({ name: 'privacy' }).select(this.policy.privacyChecked).selectedColor(Paper.purple)
            .enabled(!this.saving).accessibilityText('我已阅读并同意隐私政策')
            .onChange((value: boolean) => { this.policy.privacyChecked = value; })
          Text('我已阅读并同意').fontSize(13).fontColor(Paper.ink)
          this.link('《隐私政策》', 'privacy')
        }.width('100%')
        Row({ space: 5 }) {
          Checkbox({ name: 'terms' }).select(this.policy.termsChecked).selectedColor(Paper.purple)
            .enabled(!this.saving).accessibilityText('我已阅读并同意用户协议')
            .onChange((value: boolean) => { this.policy.termsChecked = value; })
          Text('我已阅读并同意').fontSize(13).fontColor(Paper.ink)
          this.link('《用户协议》', 'terms')
        }.width('100%')
      }.width('100%')
      if (this.policy.error) { Text(this.policy.error).fontSize(12).fontColor('#A05268').width('100%') }
      Row({ space: 10 }) {
        Button('取消', { type: ButtonType.Normal }).height(44).layoutWeight(1).borderRadius(8)
          .fontColor(Paper.ink).backgroundColor(Paper.field).enabled(!this.saving).onClick(this.onCancel)
        Button(this.saving ? '正在确认' : '同意并继续', { type: ButtonType.Normal }).id('legal-accept')
          .height(44).layoutWeight(1).borderRadius(8).fontColor(Color.White).backgroundColor(Paper.purple)
          .enabled(!this.saving && this.policy.canAccept()).onClick(this.onAccept)
      }.width('100%')
      Row({ space: 6 }) {
        this.link('未成年人规则', 'minors')
        this.link('第三方服务清单', 'third-parties')
      }.width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
