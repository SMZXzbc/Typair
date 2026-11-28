import { ChatStore } from '../model/ChatStore';
import { Paper } from '../model/PaperTheme';

@Component
export struct SentencePreview {
  @ObjectLink vm: ChatStore;
  @Prop compact: boolean = false;
  private full(): void {
    const item = this.vm.outgoingPreview;
    if (!item) { return; }
    this.getUIContext().showAlertDialog({title:'上一句 · '+this.vm.sentenceStatus(),message:(item.text || item.label)+(item.error?'\n\n'+item.error:''),confirm:{value:'知道了',action:()=>{}}});
  }
  build() {
    Row({space:5}) {
      if (this.vm.outgoingPreview) {
        Button() {Column({space:1}) {
          Text(this.vm.outgoingPreview.label).fontSize(11).fontColor(Paper.muted).maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis}).width('100%')
          Text(this.vm.sentenceStatus()+(this.vm.queuedCount?' · 另有'+this.vm.queuedCount+'句等待':'')).fontSize(11).fontColor(this.vm.outgoingPreview.state==='failed'||this.vm.outgoingPreview.state==='unconfirmed'?'#A85871':Paper.muted).maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis}).width('100%')
        }.width('100%').alignItems(HorizontalAlign.Start)}.layoutWeight(1).height(this.compact?32:42).padding({left:7,right:5}).backgroundColor(Color.Transparent).focusOnTouch(false).accessibilityText('上一句，'+this.vm.sentenceStatus()+'，点按查看全文').onClick(()=>{this.full();})
        if (this.vm.outgoingPreview.state==='failed'||this.vm.outgoingPreview.state==='unconfirmed') {
          Button('重试').fontSize(11).height(32).padding({left:7,right:7}).backgroundColor(Color.Transparent).fontColor(Paper.purple).focusOnTouch(false).onClick(()=>{this.vm.action(async()=>{await this.vm.retrySentence();});})
        }
        if (this.vm.outgoingPreview.state==='failed') {
          Button('编辑').fontSize(11).height(32).padding({left:7,right:7}).backgroundColor(Color.Transparent).fontColor(Paper.purple).focusOnTouch(false).onClick(()=>{this.vm.editFailedSentence();})
        }
        if (this.vm.editingSentence) {
          Button('返回草稿').fontSize(11).height(32).padding({left:7,right:7}).backgroundColor(Color.Transparent).fontColor(Paper.purple).focusOnTouch(false).onClick(()=>{this.vm.cancelSentenceEdit();})
        }
      }
    }.width('100%').height(this.compact?34:46).borderRadius(8).backgroundColor(this.vm.outgoingPreview?Paper.field:Color.Transparent)
  }
}
