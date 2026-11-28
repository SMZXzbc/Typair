import { Paper } from '../model/PaperTheme';
import { chat, ChatStore } from '../model/ChatStore';
import { AccountSecurityStore, LoginRecord } from '../model/AccountSecurityStore';
import { pasteboard } from '@kit.BasicServicesKit';
import { HuaweiAccountStore } from '../model/HuaweiAccountStore';

@Component
export struct AccountSecurityPanel {
  @ObjectLink vm: ChatStore;
  @Prop @Watch('pageChanged') page: string = 'account-security';
  onNavigate: (page: string) => void = () => {};
  @State private account: AccountSecurityStore = new AccountSecurityStore(chat);
  @State private huawei: HuaweiAccountStore = new HuaweiAccountStore(chat);
  @State private currentPassword: string = '';
  @State private newPassword: string = '';
  @State private confirmation: string = '';
  @State private closeVerification: boolean = false;
  aboutToAppear(): void { this.account = new AccountSecurityStore(this.vm); this.huawei = new HuaweiAccountStore(this.vm); this.loadPage(); }
  aboutToDisappear(): void { this.clearFields(); this.account.reset(); this.huawei.dispose(); }
  private pageChanged(): void { this.clearFields(); this.account.reset(); this.huawei.dispose(); this.huawei = new HuaweiAccountStore(this.vm); this.loadPage(); }
  private loadPage(): void {
    if (this.page === 'account-security' || this.page === 'account-logins') { this.account.load(); }
    if (this.page === 'account-huawei') { this.huawei.load(); }
  }
  private clearFields(): void { this.currentPassword = ''; this.newPassword = ''; this.confirmation = ''; this.closeVerification = false; }
  private timestamp(value: string): string {
    const date = new Date(value); return `${date.getFullYear()}/${date.getMonth()+1}/${date.getDate()} ${date.getHours().toString().padStart(2,'0')}:${date.getMinutes().toString().padStart(2,'0')}`;
  }
  private async copyID(): Promise<void> {
    const value = this.vm.user?.username || '';
    try { await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, value)); this.vm.notice = 'Typair ID 已复制'; }
    catch (_) { this.account.error = '暂时无法复制，请稍后重试'; }
  }
  @Builder
  section(label: string) { Text(label).fontSize(14).fontColor(Paper.muted).width('100%').margin({ top: 23, bottom: 12 }) }
  @Builder
  divider() { Divider().strokeWidth(0.5).color(Paper.line).margin({ left: 16, right: 16 }) }
  @Builder
  icon(resource: Resource) { Image(resource).width(21).height(21).objectFit(ImageFit.Contain).margin({ right: 14 }).accessibilityLevel('no') }
  @Builder
  entry(label: string, description: string, resource: Resource, target: string) {
    Button({ type: ButtonType.Normal }) {
      Row() {
        this.icon(resource)
        Column({ space: 5 }) {
          Text(label).fontSize(15).fontColor(Paper.ink).width('100%')
          if (description) { Text(description).fontSize(11).fontColor(Paper.muted).lineHeight(18).width('100%') }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Image($r('app.media.typair_ui_chevron')).width(14).height(14).opacity(0.65).margin({ left: 10 }).accessibilityLevel('no')
      }.width('100%').constraintSize({ minHeight: description ? 76 : 60 }).padding({ left: 16, right: 16, top: 12, bottom: 12 })
    }.width('100%').padding(0).backgroundColor(Color.Transparent).borderRadius(0).accessibilityText(label).enabled(!this.account.busy).onClick(() => { this.onNavigate(target); })
  }
  @Builder
  mainPage() {
    this.section('账号信息')
    Column() {
      Button({ type: ButtonType.Normal }) {
        Row() {
          this.icon($r('app.media.typair_ui_profile'))
          Text('Typair ID').fontSize(15).fontColor(Paper.ink).layoutWeight(1)
          Text(this.vm.user?.username || '').fontSize(12).fontColor(Paper.muted).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).constraintSize({ maxWidth: '45%' }).margin({ right: 10 })
          Image($r('app.media.security_copy')).width(19).height(19)
        }.width('100%').padding(16).constraintSize({ minHeight: 60 })
      }.width('100%').backgroundColor(Color.Transparent).borderRadius(0).padding(0).accessibilityText('复制我的 Typair ID').onClick(() => { this.copyID(); })
      this.divider()
      this.entry('修改密码', '验证当前密码后修改', $r('app.media.security_key'), 'account-password')
      this.divider()
      this.entry('华为账号', this.account.data?.huawei?.bound ? '已绑定 · 可用于登录和找回密码' : '绑定后，可用于登录和找回密码', $r('app.media.settings_shield'), 'account-huawei')
    }.width('100%').backgroundColor(Paper.card).borderRadius(16).border({ width: 0.5, color: Paper.line }).clip(true)
    this.section('当前设备')
    Row() {
      this.icon($r('app.media.security_phone'))
      Column({ space: 6 }) { Text('HarmonyOS 手机').fontSize(15).fontColor(Paper.ink); Text('正在使用').fontSize(11).fontColor(Paper.muted) }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Text('本机').fontSize(11).fontColor('#6E866E').padding({ left: 11, right: 11, top: 5, bottom: 5 }).backgroundColor('#EAF0E6').borderRadius(12)
    }.width('100%').padding(16).constraintSize({ minHeight: 76 }).backgroundColor(Paper.card).borderRadius(16).border({ width: 0.5, color: Paper.line })
    this.section('安全管理')
    Column() {
      this.entry('登录记录', '', $r('app.media.security_history'), 'account-logins')
      this.divider()
      this.entry('注销账号', '查看注销说明', $r('app.media.typair_ui_profile'), 'account-close')
    }.width('100%').backgroundColor(Paper.card).borderRadius(16).border({ width: 0.5, color: Paper.line }).clip(true)
  }
  @Builder
  huaweiPage() {
    Text(this.huawei.bound ? '华为账号已绑定' : '绑定你的华为账号').fontSize(22).fontColor(Paper.ink).width('100%').margin({ top: 22, bottom: 14 })
    Text('保留你现在的 Typair ID、好友和聊天记录。绑定后，可用华为账号登录，也可验证身份后重设密码。').fontSize(14).fontColor(Paper.muted).lineHeight(25).width('100%').margin({ bottom: 18 })
    if (this.huawei.boundAt) { Text('绑定时间：' + this.timestamp(this.huawei.boundAt || '')).fontSize(12).fontColor(Paper.muted).width('100%').margin({ bottom: 18 }) }
    if (this.huawei.loading) { LoadingProgress().width(26).height(26).color(Paper.purple) }
    else if (this.huawei.configured) {
      Text('验证当前 Typair 密码，再通过华为系统授权。').fontSize(12).fontColor(Paper.muted).lineHeight(22).width('100%').margin({ bottom: 12 })
      TextInput({ placeholder: '当前 Typair 登录密码', text: this.currentPassword }).type(InputType.Password).maxLength(128).height(50).backgroundColor(Paper.field).borderRadius(10).enabled(!this.huawei.busy)
        .id('huawei-current-password').onChange((value: string) => { this.currentPassword = value; this.huawei.error = ''; })
      Button(this.huawei.busy ? '正在验证…' : this.huawei.bound ? '验证并解除绑定' : '验证并绑定华为账号').id('huawei-bind').height(48).width('100%').margin({ top: 22 }).backgroundColor('#EFEDF2').fontColor('#51495F').borderRadius(10).enabled(!this.huawei.busy)
        .onClick(() => {
          if (this.huawei.bound) {
            this.getUIContext().showAlertDialog({ title: '解除华为账号绑定？', message: '需要验证当前密码和已绑定的华为账号。解除后，已有登录会退出，请使用 Typair ID 和密码重新登录。', primaryButton: { value: '取消', action: () => {} }, secondaryButton: { value: '继续验证', action: () => { this.changeHuaweiBinding(true); } } });
          } else { this.changeHuaweiBinding(false); }
        })
    } else { Text('华为账号服务暂不可用，请稍后重试。').fontSize(13).fontColor(Paper.muted).lineHeight(23).width('100%') }
    Text('仅使用华为身份标识完成验证，不读取手机号、头像或昵称。每个华为账号只能绑定一个 Typair 账号。').fontSize(12).fontColor(Paper.muted).lineHeight(22).width('100%').margin({ top: 20 })
    if (this.huawei.error) { Text(this.huawei.error).fontSize(12).fontColor('#AA465B').lineHeight(21).width('100%').margin({ top: 16 }) }
    if (this.huawei.notice) { Text(this.huawei.notice).fontSize(12).fontColor(Paper.purple).lineHeight(21).width('100%').margin({ top: 16 }) }
    if (!this.huawei.configured && !this.huawei.loading) { Button('重新加载').height(44).fontSize(12).fontColor(Paper.purple).backgroundColor(Color.Transparent).onClick(() => { this.huawei.load(); }) }
  }
  private async changeHuaweiBinding(unbind: boolean): Promise<void> {
    if (await this.huawei.bind(this.currentPassword, unbind)) { this.currentPassword = ''; }
  }
  @Builder
  passwordPage() {
    Text('验证当前密码后，设置新的登录密码。更新成功后，需要重新登录。').fontSize(13).fontColor(Paper.muted).lineHeight(23).width('100%').margin({ top: 16, bottom: 22 })
    TextInput({ placeholder: '当前密码', text: this.currentPassword }).type(InputType.Password).maxLength(128).height(50).backgroundColor(Paper.field).borderRadius(10).margin({ bottom: 12 }).onChange((value: string) => { this.currentPassword = value; this.account.error = ''; })
    TextInput({ placeholder: '新密码，8–128 位', text: this.newPassword }).type(InputType.Password).maxLength(128).height(50).backgroundColor(Paper.field).borderRadius(10).margin({ bottom: 12 }).onChange((value: string) => { this.newPassword = value; this.account.error = ''; })
    TextInput({ placeholder: '再次输入新密码', text: this.confirmation }).type(InputType.Password).maxLength(128).height(50).backgroundColor(Paper.field).borderRadius(10).margin({ bottom: 24 }).onChange((value: string) => { this.confirmation = value; this.account.error = ''; })
    Button(this.account.busy ? '正在更新…' : '更新密码').height(48).width('100%').backgroundColor('#EFEDF2').fontColor('#51495F').borderRadius(10).enabled(!this.account.busy)
      .onClick(() => { this.account.changePassword(this.currentPassword, this.newPassword, this.confirmation); })
  }
  @Builder
  loginRecords() {
    Text('这里只显示真实登录记录，不记录精确位置或 IP 地址。').fontSize(12).fontColor(Paper.muted).lineHeight(21).width('100%').margin({ top: 18, bottom: 16 })
    if (this.account.loading) { LoadingProgress().width(26).height(26).color(Paper.purple) }
    else if (!this.account.data?.records.length && !this.account.error) { Text('暂无登录记录。更新后再次登录时，会记录新的登录活动。').fontSize(13).fontColor(Paper.muted).lineHeight(23).padding(16) }
    ForEach(this.account.data?.records || [], (record: LoginRecord) => {
      Row() {
        this.icon($r('app.media.security_phone'))
        Column({ space: 6 }) { Text(record.client).fontSize(14).fontColor(Paper.ink); Text(this.timestamp(record.createdAt)).fontSize(12).fontColor(Paper.muted) }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        if (record.current) { Text('当前登录').fontSize(11).fontColor('#6E866E') }
      }.width('100%').padding(16).backgroundColor(Paper.card).borderRadius(12).margin({ bottom: 10 })
    }, (record: LoginRecord) => record.id)
  }
  @Builder
  closeAccountPage() {
    Text('注销前，请确认这些变化').fontSize(19).fontColor(Paper.ink).width('100%').margin({ top: 18, bottom: 18 })
    Text('账号资料、好友关系、登录凭据和登录记录会被删除，现有登录会退出。注销后无法在应用内恢复。').fontSize(14).fontColor(Paper.ink).lineHeight(25).width('100%').margin({ bottom: 14 })
    Text('已发送给好友的正式消息和附件可能仍保留在对方记录中，以匿名作者标识展示。已有服务备份不会由本次操作立即擦除。').fontSize(12).fontColor(Paper.muted).lineHeight(23).width('100%').margin({ bottom: 24 })
    if (!this.closeVerification) {
      Button('已了解，继续验证').height(48).width('100%').backgroundColor('#EFEDF2').fontColor('#51495F').borderRadius(10).onClick(() => { this.closeVerification = true; })
    } else {
      TextInput({ placeholder: '当前登录密码', text: this.currentPassword }).type(InputType.Password).height(50).maxLength(128).backgroundColor(Paper.field).margin({ bottom: 12 }).onChange((value: string) => { this.currentPassword = value; this.account.error = ''; })
      Text('请输入完整的 Typair ID：' + (this.vm.user?.username || '')).fontSize(12).fontColor(Paper.muted).width('100%').margin({ bottom: 8 })
      TextInput({ placeholder: '输入 Typair ID 确认', text: this.confirmation }).height(50).maxLength(32).backgroundColor(Paper.field).margin({ bottom: 20 }).onChange((value: string) => { this.confirmation = value; this.account.error = ''; })
      Button(this.account.busy ? '正在处理…' : '确认注销账号').height(48).width('100%').backgroundColor('#F3EBE8').fontColor('#9C6F75').borderRadius(10).enabled(!this.account.busy)
        .onClick(() => {
          if (!this.currentPassword || this.confirmation !== this.vm.user?.username) { this.account.error = '请输入当前密码和完整的 Typair ID'; return; }
          this.getUIContext().showAlertDialog({ title: '确认注销这个账号？', message: '本次操作无法在应用内撤销。', primaryButton: { value: '取消', action: () => {} }, secondaryButton: { value: '确认注销', fontColor: '#9C6F75', action: () => { this.account.closeAccount(this.currentPassword, this.confirmation); } } });
        })
    }
  }
  build() {
    Column() {
      Scroll() {
        Column() {
          if (this.page === 'account-password') { this.passwordPage() }
          else if (this.page === 'account-huawei') { this.huaweiPage() }
          else if (this.page === 'account-logins') { this.loginRecords() }
          else if (this.page === 'account-close') { this.closeAccountPage() }
          else { this.mainPage() }
          if (this.account.error) {
            Text(this.account.error).fontSize(12).fontColor('#AA465B').lineHeight(21).width('100%').margin({ top: 16 })
            if (this.page === 'account-logins' || this.page === 'account-security') { Button('重新加载').fontSize(12).fontColor(Paper.purple).backgroundColor(Color.Transparent).height(44).onClick(() => { this.account.load(); }) }
          }
          if (this.vm.notice) { Text(this.vm.notice).fontSize(12).fontColor(Paper.muted).lineHeight(20).width('100%').margin({ top: 10 }) }
        }.width('100%').padding({ left: 24, right: 24, bottom: 24 }).alignItems(HorizontalAlign.Start)
      }.width('100%').layoutWeight(1).scrollBar(BarState.Off).align(Alignment.TopStart)
      if (this.page === 'account-security') {
        Column({ space: 12 }) {
          Button('退出登录').height(50).width('100%').backgroundColor('#F3EBE8').fontColor('#9C6F75').fontSize(16).border({ width: 0.5, color: '#E6DAD5' }).borderRadius(11)
            .enabled(!this.vm.busy).onClick(() => { this.vm.action(async () => { await this.vm.logout(); }); })
          Text('仅退出当前设备').fontSize(11).fontColor(Paper.muted)
        }.width('100%').padding({ left: 24, right: 24, top: 14, bottom: 22 })
      }
    }.width('100%').height('100%').backgroundColor(Paper.canvas)
  }
}
