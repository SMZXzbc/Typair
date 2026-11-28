import { SamePageStore, SamePageInvitation } from '../model/SamePageStore';
import { ChatStore } from '../model/ChatStore';
import { Paper } from '../model/PaperTheme';

@Component
export struct SamePagePreferenceControls {
  @ObjectLink interactions: SamePageStore;
  @Builder
  preference(label: string, key: string, value: boolean) {
    Row() {
      Text(label).fontSize(14).fontColor(Paper.ink).layoutWeight(1)
      Toggle({type:ToggleType.Switch,isOn:value}).selectedColor(Paper.purple).enabled(!this.interactions.busy)
        .accessibilityText(label).onChange((enabled:boolean)=>{if (enabled !== value) { this.interactions.preference(key,enabled); }})
    }.width('100%').height(48)
  }
  build() {
    Column() {
      this.preference('同页邀请提醒','inviteAlerts',this.interactions.preferences.inviteAlerts)
      Divider().strokeWidth(0.5).color(Paper.line)
      this.preference('接收和发送星光','knocksEnabled',this.interactions.preferences.knocksEnabled)
      Divider().strokeWidth(0.5).color(Paper.line)
      this.preference('星光触感','knockHaptics',this.interactions.preferences.knockHaptics)
    }.width('100%')
  }
}

@Component
export struct SamePagePanel {
  @ObjectLink vm: ChatStore;
  @ObjectLink interactions: SamePageStore;
  @Prop blocked: boolean = false;
  private accept(item: SamePageInvitation): void { this.vm.acceptSamePage(item.id); }
  @Builder
  card(item: SamePageInvitation) {
    Column({space:7}) {
      Text(item.from.nickname).fontSize(14).fontWeight(FontWeight.Medium).fontColor(Paper.ink).width('100%')
      Text('邀请你来同页坐一会儿').fontSize(13).fontColor(Paper.muted).width('100%')
      Row({space:10}) {
        Blank()
        Button('忽略').height(44).backgroundColor(Color.Transparent).fontColor(Paper.purple).fontSize(13).enabled(!this.interactions.busy)
          .onClick(()=>{this.interactions.answer(item.id,false);})
        Button('去同页').height(44).backgroundColor('#EFEDF2').fontColor('#51495F').fontSize(13).enabled(!this.interactions.busy)
          .onClick(()=>{this.accept(item);})
      }.width('100%')
    }.width('100%').padding(15).backgroundColor(Paper.card).border({width:0.5,color:Paper.line}).borderRadius(15)
  }
  build() {
    Stack({alignContent:Alignment.Top}) {
      if (this.vm.user && this.vm.isActive() && !this.blocked && this.vm.current?.type !== 'room') {
        if (this.interactions.panel) {
          Column().width('100%').height('100%').backgroundColor('#401B1427').onClick(()=>{this.interactions.panel=false;})
          Scroll() {
            Column({space:12}) {
              Row() {Text('同页邀请').fontSize(20).fontColor(Paper.ink).layoutWeight(1);Button('×').height(44).width(44).fontSize(24).backgroundColor(Color.Transparent).fontColor(Paper.muted).accessibilityText('关闭同页邀请').onClick(()=>{this.interactions.panel=false;})}.width('100%')
              if (!this.interactions.incoming.length) { Text('暂时没有邀请。打开好友聊天，可以邀请对方来坐一会儿。').fontSize(13).fontColor(Paper.muted).lineHeight(22).width('100%') }
              ForEach(this.interactions.incoming,(item:SamePageInvitation)=>{this.card(item)},(item:SamePageInvitation)=>item.id)
              ForEach(this.interactions.outgoing,(item:SamePageInvitation)=>{
                Row(){Text(item.to.nickname+' · '+(item.status==='accepted'?'已接受，等你来同页':'邀请已送达')).fontSize(13).fontColor(Paper.muted).layoutWeight(1);if(item.status==='accepted'){Button('进入聊天').height(44).fontSize(12).fontColor(Paper.purple).backgroundColor(Color.Transparent).onClick(()=>{this.interactions.panel=false;this.vm.openSamePageConversation(item.conversationId);})}}.width('100%')
              },(item:SamePageInvitation)=>item.id)
              SamePagePreferenceControls({interactions:this.interactions})
              Text('长按对方纸页空白处，送出星光。仅在双方同页时生效；关闭邀请提醒后，仍可在这里查看邀请。').fontSize(11).fontColor(Paper.muted).lineHeight(20).width('100%')
              if(this.interactions.error){Text(this.interactions.error).fontSize(12).fontColor('#AA465B').width('100%')}
            }.width('100%').padding(22).backgroundColor(Paper.canvas).borderRadius(22)
          }.width('94%').constraintSize({maxWidth:440,maxHeight:'82%'}).margin({top:60}).scrollBar(BarState.Auto)
        } else if (this.interactions.preferences.inviteAlerts && this.interactions.incoming.length && !(this.vm.bothPresent && this.vm.current?.id===this.interactions.incoming[0].conversationId && this.vm.page==='live')) {
          Column({space:5}) {this.card(this.interactions.incoming[0]);if(this.interactions.error){Text(this.interactions.error).fontSize(12).fontColor('#AA465B')}}.width('92%').constraintSize({maxWidth:420}).margin({top:80})
        }
        if (!this.interactions.panel && (this.interactions.notice || this.interactions.error)) {
          Text(this.interactions.error || this.interactions.notice).fontSize(12).fontColor(this.interactions.error ? '#AA465B' : Paper.purple)
            .padding(12).backgroundColor(Paper.card).borderRadius(12).constraintSize({maxWidth:'90%'}).align(Alignment.Bottom).margin({bottom:76})
            .onClick(()=>{this.interactions.notice='';this.interactions.error='';})
        }
      }
    }.width('100%').height('100%').hitTestBehavior(HitTestMode.Transparent)
  }
}
