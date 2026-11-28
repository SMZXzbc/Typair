import { BlockStore, BlockedUser } from '../model/BlockStore';
import { Paper } from '../model/PaperTheme';

@Component
export struct BlockPanel {
  @ObjectLink blocks: BlockStore;
  onClose: () => void = () => {};

  private confirmChange(id: string, blocked: boolean): void {
    this.getUIContext().showAlertDialog({
      title: blocked ? '拉黑这位用户？' : '解除拉黑？',
      message: blocked ? '拉黑后，双方不能继续发送消息、共享实时输入或发出邀请。已有正式聊天记录仍可查看。' :
        '解除后，双方可以按现有好友权限继续交流。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: blocked ? '拉黑' : '解除', action: () => { this.blocks.change(id, blocked); } }
    });
  }

  build() {
    Column() {
      Row() {
        Button('‹').width(44).height(48).fontSize(26).fontColor(Paper.purple).backgroundColor(Color.Transparent)
          .accessibilityText('返回').onClick(() => { this.onClose(); })
        Text(this.blocks.targetId ? this.blocks.targetName : '拉黑名单').fontSize(19).fontColor(Paper.ink).layoutWeight(1)
        Button('刷新').height(44).fontSize(13).fontColor(Paper.purple).backgroundColor(Color.Transparent)
          .enabled(!this.blocks.loading).onClick(() => { this.blocks.load(); })
      }.width('100%')
      Scroll() {
        Column({ space: 14 }) {
          if (this.blocks.targetId) {
            Button(this.blocks.isBlocked(this.blocks.targetId) ? '解除拉黑' : '拉黑这位用户').width('100%').height(44)
              .backgroundColor(Paper.field).fontColor(Paper.purple).enabled(!this.blocks.busy && !this.blocks.loading)
              .onClick(() => { this.confirmChange(this.blocks.targetId, !this.blocks.isBlocked(this.blocks.targetId)); })
          } else {
            if (!this.blocks.loading && !this.blocks.error && !this.blocks.blocks.length) {
              Text('暂无拉黑用户').fontColor(Paper.muted).fontSize(14)
            }
            ForEach(this.blocks.blocks, (item: BlockedUser) => {
              Row({ space: 12 }) {
                Text(item.user.nickname).fontColor(Paper.ink).fontSize(15).layoutWeight(1)
                Button('解除拉黑').height(44).fontSize(13).fontColor(Paper.purple).backgroundColor(Paper.field)
                  .enabled(!this.blocks.busy && !this.blocks.loading).onClick(() => { this.confirmChange(item.user.id, false); })
              }.width('100%')
            }, (item: BlockedUser) => item.user.id)
          }
          if (this.blocks.loading) { Text('正在读取拉黑名单…').fontSize(13).fontColor(Paper.muted) }
          if (this.blocks.error) { Text(this.blocks.error).fontSize(13).fontColor('#AA465B') }
          if (this.blocks.notice) { Text(this.blocks.notice).fontSize(13).fontColor(Paper.purple) }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(20)
      }.width('100%').layoutWeight(1).scrollBar(BarState.Off)
    }.width('100%').height('100%').backgroundColor(Paper.canvas)
  }
}
