import { Paper } from '../model/PaperTheme';
import { ChatStore } from '../model/ChatStore';
import { Message } from '../model/Models';
import { HistoryEntry } from './HistoryEntry';
import { HistoryRowData,HistoryRow,historyDayLabel,historyClock } from '../model/HistoryPaper';
import { chatVoice } from '../network/ChatVoice';

@Component
export struct HistoryMessages {
  @ObjectLink vm: ChatStore;
  @Prop @Watch('locate') positionRevision: number = 0;
  @Prop @Watch('sync') items: Message[] = [];
  @State loading: boolean = false;
  private source: HistoryRowData = new HistoryRowData();
  private scroller: Scroller = new Scroller();
  private timer: number = -1;
  private firstVisible: number = 0;
  private conversationId: string = '';
  private sync(): void {this.source.update(this.items);}
  aboutToAppear(): void {this.conversationId=this.vm.current?.id || '';this.sync();this.locate();}
  aboutToDisappear(): void {try {const message=this.items[this.firstVisible];if(message) {this.vm.rememberHistoryViewport(this.conversationId,{id:message.id,offset:this.scroller.getItemRect(this.firstVisible).y});}} catch(_) {}chatVoice.stopPlayback();if(this.timer>=0) {clearTimeout(this.timer);this.timer=-1;}}
  private locate(): void {
    if(this.timer>=0) {clearTimeout(this.timer);}if(!this.items.length) {return;}
    this.timer=setTimeout(() => {this.timer=-1;if(this.vm.page!=='history') {return;}const target=this.vm.historyTargetId,viewport=this.vm.historyViewport(),id=target||viewport?.id||'',index=this.items.findIndex((message: Message) => message.id===id);
      if(index>=0) {this.scroller.scrollToIndex(index,false,target?ScrollAlign.CENTER:ScrollAlign.START);if(!target && viewport) {this.scroller.scrollBy(0,-viewport.offset);}} else if(!target) {this.scroller.scrollEdge(Edge.Bottom);}
    },0);
  }
  private datePicker(day: string=''): void {
    if(this.loading) {return;}
    const owner=this.vm.user?.id,id=this.conversationId;
    this.getUIContext().showDatePickerDialog({start:new Date('1970-01-01'),end:new Date(),selected:day?new Date(day+'T12:00:00+08:00'):new Date(),onDateAccept:(date: Date) => {
      if(owner!==this.vm.user?.id || id!==this.vm.current?.id || this.vm.page!=='history') {return;}
      const selected=`${date.getFullYear()}-${(date.getMonth()+1).toString().padStart(2,'0')}-${date.getDate().toString().padStart(2,'0')}`;
      this.vm.action(async () => {this.loading=true;try {await this.vm.locateHistoryDay(selected);} finally {this.loading=false;}});
    }});
  }
  private page(newer: boolean): void {if(this.loading) {return;}this.vm.action(async () => {this.loading=true;try {await this.vm.loadHistory(!newer,newer);} finally {this.loading=false;}});}
  build() {
    Column() {
      Row() {
        Button('按日期查找').fontSize(12).fontColor(Paper.muted).backgroundColor(Color.Transparent).height(40).padding({left:0,right:10}).enabled(!this.loading).onClick(() => {this.datePicker();})
        Blank()
        if(this.vm.hasMore) {Button(this.loading?'正在加载…':'↑ 查看更早记录').fontSize(12).fontColor(Paper.muted).backgroundColor(Color.Transparent).height(40).padding({left:10,right:0}).enabled(!this.loading).onClick(() => {this.page(false);})}
      }.width('100%').height(40).padding({left:22,right:22})
      List({space:22,scroller:this.scroller}) {
        if(!this.items.length) {ListItem() {Text(this.vm.error?'记录暂不可用，请返回重试':this.vm.historyTargetId?'正在定位消息…':'还没有正式发送的消息').fontSize(14).fontColor(Paper.muted).textAlign(TextAlign.Center).width('100%').padding({top:60})}}
        LazyForEach(this.source,(row: HistoryRow) => {
          ListItem() {
            Column({space:9}) {
              if(row.day) {Row({space:10}) {Divider().width(20).color(Paper.line);Text(historyDayLabel(row.day)).fontSize(11).fontColor(Paper.muted).padding({top:7,bottom:7}).onClick(() => {this.datePicker(row.day);});Divider().width(20).color(Paper.line)}.width('100%').justifyContent(FlexAlign.Center).padding({bottom:7})}
              Row() {
                if(row.message.senderId===this.vm.user?.id) {Blank().layoutWeight(1)}
                Column({space:7}) {
                  if(row.showAuthor) {Text(row.message.senderId===this.vm.user?.id?'我':this.vm.current?.peer?.nickname||'对方').fontSize(11).fontColor(Paper.muted)}
                  HistoryEntry({vm:this.vm,message:row.message,own:row.message.senderId===this.vm.user?.id,query:row.message.id===this.vm.historyTargetId?this.vm.historyQuery:''})
                  Text(historyClock(row.message.createdAt)).fontSize(10).fontColor(Paper.muted)
                }.width('80%').alignItems(row.message.senderId===this.vm.user?.id?HorizontalAlign.End:HorizontalAlign.Start)
                  .border({width:{bottom:row.message.id===this.vm.historyTargetId && !this.vm.historyQuery?0.5:0},color:Paper.line})
                if(row.message.senderId!==this.vm.user?.id) {Blank().layoutWeight(1)}
              }.width('100%')
            }.width('100%')
          }
        },(row: HistoryRow) => row.message.id)
        if(this.vm.hasNewer) {ListItem() {Button(this.loading?'正在加载…':'查看之后的记录 ↓').fontSize(12).fontColor(Paper.muted).backgroundColor(Color.Transparent).height(44).width('100%').enabled(!this.loading).onClick(() => {this.page(true);})}}
        else if(this.items.length) {ListItem() {Text('已到最新记录').fontSize(11).fontColor(Paper.muted).width('100%').textAlign(TextAlign.Center).padding({top:12,bottom:20})}}
      }.layoutWeight(1).width('100%').padding({left:22,right:22,top:6,bottom:12}).scrollBar(BarState.Auto).cachedCount(3).maintainVisibleContentPosition(true).onScrollIndex((first: number) => {this.firstVisible=first;})
    }.width('100%').layoutWeight(1).backgroundColor(Paper.canvas)
  }
}
