import { Paper } from '../model/PaperTheme';
import { UIAbility, ConfigurationConstant, Want } from '@kit.AbilityKit';
import { AssetSessionVault } from '../network/AssetSessionVault';
import { FriendNotifications } from '../network/FriendNotifications';
import { HuaweiPushDevice } from '../network/HuaweiPushDevice';
import { HuaweiAccountDevice } from '../network/HuaweiAccountDevice';
import { CloudPush } from '../model/CloudPush';
import { pushService, pushCommon } from '@kit.PushKit';
import { window } from '@kit.ArkUI';
import { chat } from '../model/ChatStore';
import { social } from '../model/SocialStore';
import { startup } from '../model/StartupState';
import { appKeyboard } from '../model/KeyboardState';
import { legal } from '../model/LegalStore';

interface PushNoticeData { typairNotice: boolean; conversationId: string; noticeUserId: string; messageId: string; }
interface PushClickAction { data?: PushNoticeData; }
interface PushNotification { clickAction?: PushClickAction; }
interface PushMessageData { notification?: PushNotification; }

export default class EntryAbility extends UIAbility {
  private mainWindow: window.Window | null = null;
  private keyboardChanged: (height: number) => void = (height: number) => {appKeyboard.height=height;};
  private tokenUpdated: (token: string) => void = (_token: string) => { chat.syncCloudPush(); };
  private pushListening:boolean=false;
  onCreate(want: Want): void {
    this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT);
    chat.context = this.context;
    chat.sessionVault = new AssetSessionVault();
    chat.huaweiAuthorizer = new HuaweiAccountDevice(this.context);
    chat.notifier = new FriendNotifications(this.context, (): boolean => chat.isActive() && chat.notificationsEnabled && chat.presenceMode() === 'online');
    chat.cloudPush = new CloudPush(new HuaweiPushDevice(this.context));
    chat.onPrivacyReady=()=>{this.startPushListeners();};
    this.handleNotice(want);
  }
  private startPushListeners():void{
    if(this.pushListening || !legal.accepted){return;}this.pushListening=true;
    // These callbacks require newer system APIs; permission/token acquisition is
    // deferred until the user enables friend notifications.
    try { pushService.on('tokenUpdate', this, this.tokenUpdated); } catch (_) {}
    try {
      pushService.receiveMessage('DEFAULT', this, (payload: pushCommon.PushPayload): void => {
        if (payload.type !== 'ALERT' || payload.data.length > 8192) { return; }
        try {
          const data = (JSON.parse(payload.data) as PushMessageData).notification?.clickAction?.data;
          if (data?.typairNotice === true && typeof data.conversationId === 'string' && typeof data.noticeUserId === 'string' && typeof data.messageId === 'string') {
            if(legal.accepted){chat.receiveCloudNotice(data.conversationId, data.noticeUserId, data.messageId);}
          }
        } catch (_) {}
      });
    } catch (_) {}
  }
  onNewWant(want: Want): void { this.handleNotice(want); }
  private handleNotice(want: Want): void {
    if (want.parameters?.typairNotice === true && typeof want.parameters.conversationId === 'string' && typeof want.parameters.noticeUserId === 'string') {
      chat.queueNotice(want.parameters.conversationId as string, want.parameters.noticeUserId as string);
    }
  }
  onWindowStageCreate(stage: window.WindowStage): void {
    chat.onRoomPrivacy=(enabled:boolean)=>{this.mainWindow?.setWindowPrivacyMode(enabled).catch(()=>{});};
    this.mainWindow=stage.getMainWindowSync();this.mainWindow.on('keyboardHeightChange',this.keyboardChanged);
    this.mainWindow.setWindowSystemBarProperties({statusBarColor:Paper.canvas,navigationBarColor:Paper.canvas,statusBarContentColor:Paper.ink,navigationBarContentColor:Paper.ink}).catch(() => {});
    stage.loadContent('pages/Index');
  }
  onWindowStageDestroy(): void {this.mainWindow?.off('keyboardHeightChange',this.keyboardChanged);this.mainWindow=null;appKeyboard.height=0;}
  onForeground(): void { startup.setForeground(true); chat.setForeground(true); }
  onBackground(): void { startup.setForeground(false); chat.setForeground(false); }
  onDestroy(): void { if(this.pushListening){try { pushService.off('tokenUpdate', this.tokenUpdated); } catch (_) {}} startup.suspend(); social.dispose(); chat.dispose(); }
}
