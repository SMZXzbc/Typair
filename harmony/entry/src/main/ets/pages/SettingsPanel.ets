import { bundleManager } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { ChatStore, chat } from '../model/ChatStore';
import { SocialStore } from '../model/SocialStore';
import { SocialProfile } from '../model/SocialModels';
import { SettingsStore } from '../model/SettingsStore';
import { Paper } from '../model/PaperTheme';
import { ServiceEndpoint } from '../network/ServiceEndpoint';
import { ReleaseConfig } from '../model/ReleaseConfig';
import { PresenceSettings } from './PresenceSettings';

const PRIVACY_OPTIONS: SelectOption[] = [{value:'登录用户'},{value:'好友'},{value:'仅自己'}];

export function settingsPageTitle(page: string): string {
  switch (page) {
    case 'settings': return '设置';
    case 'settings-status': return '我的状态';
    case 'settings-security': return '账号与安全';
    case 'account-security': return '账号管理';
    case 'account-password': return '修改密码';
    case 'account-huawei': return '华为账号';
    case 'account-logins': return '登录记录';
    case 'account-close': return '注销说明';
    case 'settings-connection': return '连接诊断';
    case 'settings-about': return '关于 Typair';
    default: return '';
  }
}

@Component
export struct SettingsPanel {
  @ObjectLink vm: ChatStore;
  @ObjectLink hub: SocialStore;
  @Prop page: string = '';
  onNavigate: (page: string) => void = () => {};
  onConnection: () => void = () => {};
  @State private settings: SettingsStore = new SettingsStore(chat);
  @State private version: string = '';
  aboutToAppear(): void {
    this.settings = new SettingsStore(this.vm, (profile: SocialProfile) => {
      if (this.hub.ownProfile) { this.hub.ownProfile.visibility = profile.visibility; }
      if (this.hub.profile?.user.id === this.vm.user?.id) { this.hub.profile!.visibility = profile.visibility; }
    });
    if (this.page === 'settings-about') {
      try { this.version = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT).versionName; } catch (_) {}
    }
    if (this.page === 'settings-status') { this.settings.loadPrivacy(); }
  }
  aboutToDisappear(): void { this.settings.dispose(); }
  private async copyServer(): Promise<void> {
    try {
      await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, this.vm.baseURL));
      this.settings.notice = '服务地址已复制';
    } catch (_) { this.settings.error = '暂时无法复制，请稍后重试'; }
  }
  @Builder
  link(label: string, open: () => void, icon?: Resource, value: string = '', valueColor: string = Paper.muted) {
    Button({type:ButtonType.Normal}) {
      Row({space:10}) {
        if (icon) { Image(icon).width(18).height(18).fillColor(Paper.purple).accessibilityLevel('no') }
        Text(label).fontSize(14).fontColor(Paper.ink).layoutWeight(1)
        if (value) { Text(value).fontSize(13).fontColor(valueColor) }
        Image($r('app.media.typair_ui_chevron')).width(14).height(14).opacity(0.65).accessibilityLevel('no')
      }.width('100%').constraintSize({minHeight:icon ? 55 : 48}).padding({top:6,bottom:6})
    }.padding(0).width('100%').backgroundColor(Color.Transparent).borderRadius(0).accessibilityText(value ? label + '，' + value : label).onClick(open)
  }
  @Builder
  home() {
    this.link('我的状态', () => { this.onNavigate('settings-status'); }, $r('app.media.typair_ui_profile'),
      this.vm.presenceMode() === 'invisible' ? '隐身' : this.vm.presenceMode() === 'dnd' ? '勿扰' : '在线',
      this.vm.presenceMode() === 'online' ? '#467461' : Paper.muted)
    Divider().strokeWidth(0.5).color(Paper.line)
    this.link('账号与安全', () => { this.onNavigate('settings-security'); }, $r('app.media.settings_shield'))
    Divider().strokeWidth(0.5).color(Paper.line)
    this.link('互动设置', () => { this.vm.samePage.panel = true; this.vm.samePage.refresh(); }, $r('app.media.typair_ui_spark'))
  }
  @Builder
  security() {
    this.link('账号管理', () => { this.onNavigate('account-security'); })
    Divider().strokeWidth(0.5).color(Paper.line)
    this.link('拉黑名单', () => { this.vm.blocks.open(); })
    Button('退出登录').height(46).width('100%').fontSize(15).fontColor('#9C6F75').backgroundColor('#F3EBE8').border({width:0.5,color:'#E6DAD5'}).borderRadius(11).margin({top:24})
      .enabled(!this.vm.busy).onClick(() => { this.vm.action(async () => { await this.vm.logout(); }); })
  }
  @Builder
  messageReminders() {
    Row({space:12}) {
      Image($r('app.media.settings_bell')).width(20).height(20).accessibilityLevel('no')
      Column({space:4}) {
        Text('好友消息提醒').fontSize(15).fontColor(Paper.ink)
        Text('仅在线时可开启').fontSize(11).fontColor(Paper.muted)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Toggle({type:ToggleType.Switch,isOn:this.vm.notificationsEnabled && this.vm.presenceMode() === 'online'})
        .selectedColor(Paper.purple).enabled(!this.vm.busy && this.vm.presenceMode() === 'online')
        .accessibilityText(this.vm.presenceMode() === 'online' ? '好友消息提醒' : '好友消息提醒，当前状态不可开启')
        .onChange((value: boolean) => {
          if (this.vm.presenceMode() === 'online' && value !== this.vm.notificationsEnabled) { this.vm.action(async () => { await this.vm.setNotifications(value); }); }
        })
    }.width('100%').constraintSize({minHeight:54}).padding({top:8,bottom:8})
    Text('隐身和勿扰时暂停提醒，通知不显示消息正文。').fontSize(11).fontColor(Paper.muted).width('100%').lineHeight(19)
    if (this.vm.notificationsEnabled) { Text(this.vm.pushStatus).fontSize(11).fontColor(Paper.muted).width('100%').lineHeight(19).margin({top:3}) }
  }
  @Builder
  status() {
    PresenceSettings({vm: this.vm})
    Row() {
      Text('在线状态谁可见').fontSize(14).fontColor(Paper.ink).layoutWeight(1)
      Select(PRIVACY_OPTIONS).selected(['public','friends','self'].indexOf(this.settings.onlineVisibility)).value(this.settings.onlineVisibility ? PRIVACY_OPTIONS[['public','friends','self'].indexOf(this.settings.onlineVisibility)].value : '读取中')
        .font({size:13}).fontColor(Paper.ink).backgroundColor(Color.Transparent).enabled(!this.settings.loading && !this.settings.busy && !!this.settings.onlineVisibility)
        .onSelect((index: number) => { this.settings.saveOnlineVisibility(['public','friends','self'][index]); })
    }.width('100%').padding(15).margin({top:16}).backgroundColor(Paper.card).borderRadius(14).border({width:0.5,color:Paper.line})
    Divider().strokeWidth(0.5).color(Paper.line).margin({top:16,bottom:5})
    this.messageReminders()
    if (this.settings.error && !this.settings.onlineVisibility) { Button('重新读取').height(44).backgroundColor(Paper.field).fontColor(Paper.purple).margin({top:16}).onClick(() => { this.settings.loadPrivacy(); }) }
  }
  @Builder
  connection() {
    Row({space:9}) { Column().width(8).height(8).borderRadius(4).backgroundColor(this.vm.connected ? '#95A980' : '#BBB4BF'); Text(this.vm.connected ? '已连接' : '未连接').fontSize(17).fontColor(Paper.ink) }.width('100%').margin({top:8,bottom:24})
    Text('当前服务地址').fontSize(13).fontColor(Paper.muted).width('100%').margin({bottom:12})
    Text(this.vm.baseURL).fontSize(14).fontColor(Paper.ink).width('100%').padding(16).backgroundColor(Paper.card).borderRadius(12).copyOption(CopyOptions.LocalDevice)
    Button('复制服务地址').height(44).width('100%').backgroundColor(Paper.field).fontColor(Paper.ink).borderRadius(10).margin({top:16}).onClick(() => { this.copyServer(); })
    Button(this.settings.busy ? '正在连接…' : '检测并重连').height(44).width('100%').backgroundColor(Paper.field).fontColor(Paper.ink).borderRadius(10).margin({top:12}).enabled(!this.settings.busy).onClick(() => { this.settings.reconnect(); })
    if (!ServiceEndpoint.production) {
      Button('更换服务地址').height(44).width('100%').backgroundColor(Color.Transparent).fontColor(Paper.purple).margin({top:16}).onClick(() => { this.onConnection(); })
      Text('更换地址需要重新登录。').fontSize(11).fontColor(Paper.muted).width('100%')
    }
  }
  @Builder
  about() {
    Column({space:14}) {
      Stack() {
        Image($r('app.media.typair_launcher_background')).width(70).height(70)
        Image($r('app.media.typair_launcher_foreground')).width(70).height(70)
      }.width(70).height(70).borderRadius(17).clip(true)
      Text('Typair').fontSize(27).fontColor(Paper.ink)
      Text(this.version ? '版本 ' + this.version : '版本信息暂不可用').fontSize(12).fontColor(Paper.muted)
      Text('HarmonyOS 原生版').fontSize(12).fontColor(Paper.muted)
      if(ReleaseConfig.appFilingNumber){
        Text((/-\d+A$/i.test(ReleaseConfig.appFilingNumber)?'APP备案：':'ICP备案：')+ReleaseConfig.appFilingNumber).fontSize(12).fontColor(Paper.purple).copyOption(CopyOptions.LocalDevice).onClick(()=>{this.vm.context?.startAbility({action:'ohos.want.action.viewData',uri:ReleaseConfig.appFilingUrl}).catch(()=>{this.settings.error='暂时无法打开查询页，可复制号码在工信部备案查询系统核对';});})
      }
    }.width('100%').padding({top:30,bottom:38})
    Text('界面动效默认开启，并遵循设备的减少动态效果设置。').fontSize(12).fontColor(Paper.muted).lineHeight(23).width('100%')
  }
  build() {
    if (this.page === 'settings') {
      Column() {
        this.home()
        Blank()
        Button('关于 Typair').height(44).padding(0).fontSize(12).fontColor(Paper.muted)
          .backgroundColor(Color.Transparent).onClick(() => { this.onNavigate('settings-about'); })
      }.width('100%').height('100%').alignItems(HorizontalAlign.Start)
        .padding({left:22,right:22,top:12,bottom:16}).backgroundColor(Paper.canvas)
    } else {
      Scroll() {
        Column() {
          if (this.page === 'settings-status') { this.status() }
          else if (this.page === 'settings-security') { this.security() }
          else if (this.page === 'settings-connection') { this.connection() }
          else if (this.page === 'settings-about') { this.about() }
          if (this.settings.error || this.vm.error) { Text(this.settings.error || this.vm.error).fontSize(12).fontColor('#AA465B').width('100%').lineHeight(21).margin({top:12}) }
          if (this.settings.notice || this.vm.notice) { Text(this.settings.notice || this.vm.notice).fontSize(12).fontColor(Paper.muted).width('100%').lineHeight(21).margin({top:10}) }
        }.width('100%').alignItems(HorizontalAlign.Start).padding({left:22,right:22,top:12,bottom:24})
      }.width('100%').height('100%').scrollBar(BarState.Off).align(Alignment.TopStart).backgroundColor(Paper.canvas)
    }
  }
}
