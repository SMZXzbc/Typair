import { Paper } from '../model/PaperTheme';
import { ChatStore } from '../model/ChatStore';
import { Message } from '../model/Models';
@Component
export struct HistorySearch {
  @ObjectLink vm: ChatStore;
  onClose: () => void = () => {};
  @State query: string = '';
  @State submitted: boolean = false;
  @State searching: boolean = false;
  private sequence: number = 0;
  private controller: TextInputController = new TextInputController();
  aboutToAppear(): void {this.vm.searchConversation('');}
  aboutToDisappear(): void {++this.sequence;this.controller.stopEditing();this.vm.searchConversation('');}
  private search(): void {
    const query=this.query.trim(),sequence=++this.sequence;this.submitted=true;this.searching=!!query;
    this.vm.action(async () => {try {await this.vm.searchConversation(query);} finally {if(sequence===this.sequence) {this.searching=false;}}});
  }
  private choose(message: Message): void {
    const query=this.query.trim();this.controller.stopEditing();this.onClose();this.vm.action(async () => {await this.vm.locateChatMessage(message.id,query);});
  }
  build() {
    Column({space:12}) {
      Row({space:8}) {
        TextInput({text:this.query,placeholder:'搜索聊天记录',controller:this.controller}).id('history-search-input').height(42).layoutWeight(1).fontSize(14).backgroundColor('#F1EFF8').enterKeyType(EnterKeyType.Search)
          .onChange((value: string) => {++this.sequence;this.query=value;this.submitted=false;this.searching=false;this.vm.searchConversation('');}).onSubmit(() => {this.search();})
        Button('搜索').fontSize(13).height(40).backgroundColor(Paper.purple).fontColor(Color.White).enabled(!!this.query.trim()).onClick(() => {this.search();})
        Button('取消').fontSize(13).height(40).padding({left:7,right:7}).backgroundColor(Color.Transparent).fontColor(Paper.muted).onClick(() => {this.controller.stopEditing();this.onClose();})
      }.width('100%')
      if(this.searching) {Text('正在搜索…').fontSize(12).fontColor(Paper.muted)}
      else if(!this.submitted) {Text('输入关键词，查找这段聊天里的正式消息').fontSize(12).fontColor(Paper.muted)}
      else if(!this.vm.chatSearch.length) {Text('没有找到相关记录').fontSize(13).fontColor(Paper.muted)}
      List({space:10}) {
        ForEach(this.vm.chatSearch,(message: Message) => {ListItem() {
          Column({space:6}) {Text(message.senderId===this.vm.user?.id?'我':this.vm.current?.peer?.nickname||'对方').fontSize(11).fontColor(Paper.muted);Text(message.text||(message.stickerId?'[贴纸]':message.kind==='image'?'[图片]':'[语音]')).fontSize(15).fontColor(Paper.ink).maxLines(3).textOverflow({overflow:TextOverflow.Ellipsis})}
            .width('100%').alignItems(HorizontalAlign.Start).padding(13).backgroundColor('#F3F0FA').borderRadius(12).onClick(() => {this.choose(message);})
        }},(message: Message) => message.id)
      }.width('100%').layoutWeight(1).scrollBar(BarState.Off)
    }.width('100%').layoutWeight(1).padding({left:18,right:18,top:10,bottom:12})
  }
}
