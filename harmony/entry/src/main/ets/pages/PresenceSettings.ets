import { ChatStore } from '../model/ChatStore';
import { Paper } from '../model/PaperTheme';
interface PresenceChoice { value: string; label: string; }
const CHOICES: PresenceChoice[] = [{value:'online',label:'在线'},{value:'invisible',label:'隐身'},{value:'dnd',label:'勿扰'}];
@Component
export struct PresenceSettings {
  @ObjectLink vm: ChatStore;
  build() {
    Column({space:12}) {
      Column({space:12}) {
      Row() {
        ForEach(CHOICES,(choice: PresenceChoice)=>{
          Button({type:ButtonType.Normal}) {
            Row({space:8}) {
              if(choice.value === 'dnd') { Image($r('app.media.settings_moon')).width(16).height(16) }
              else { Column().width(11).height(11).borderRadius(6).backgroundColor(choice.value === 'online' ? '#95A980' : Color.Transparent).border({width:1,color:choice.value === 'online' ? '#95A980' : Paper.ink}) }
              Text(choice.label).fontSize(14).fontColor(Paper.ink)
            }.justifyContent(FlexAlign.Center).width('100%')
          }.layoutWeight(1).height(40).padding(0).borderRadius(9)
            .backgroundColor(this.vm.presenceMode() === choice.value ? choice.value === 'online' ? '#F1F4EC' : '#F2EEF4' : Color.Transparent)
            .border({width:this.vm.presenceMode() === choice.value ? 0.7 : 0,color:choice.value === 'online' ? '#B6C4A8' : '#C9BDDA',radius:9}).clip(true)
            .enabled(!this.vm.busy).accessibilityText(choice.label + (this.vm.presenceMode() === choice.value ? '，已选中' : ''))
            .onClick(()=>{this.vm.action(async()=>{await this.vm.setPresenceMode(choice.value);});})
        },(choice: PresenceChoice)=>choice.value)
      }.width('100%').borderRadius(10).border({width:0.5,color:Paper.line})
      Divider().strokeWidth(0.5).color(Paper.line)
      Text(this.vm.presenceMode() === 'invisible' ? '对朋友隐藏在线状态，仍可正常聊天' : this.vm.presenceMode() === 'dnd' ? '对朋友显示勿扰，暂停消息提醒' : '对允许查看状态的朋友显示在线').fontSize(11).fontColor(Paper.muted).width('100%').lineHeight(18)
      }.width('100%').padding(12).backgroundColor(Paper.card).borderRadius(14).border({width:0.5,color:Paper.line})
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
