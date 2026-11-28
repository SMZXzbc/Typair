import { pushService, pushCommon } from '@kit.PushKit';
import { preferences } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';
import { PushDevice } from '../model/CloudPush';

export class HuaweiPushDevice implements PushDevice {
  private pref: preferences.Preferences;
  constructor(context: common.UIAbilityContext) {
    this.pref = preferences.getPreferencesSync(context, { name: 'typair_push_binding' });
  }
  async token(): Promise<string> {
    const token = await pushService.getToken();
    this.pref.putSync('hasToken', true); await this.pref.flush();
    return token;
  }
  async bind(profileId: string): Promise<void> {
    // Persist before the SDK call so a crash between binding and saving cannot
    // leave an untracked account binding on the device.
    this.pref.putSync('profileId', profileId); await this.pref.flush();
    await pushService.bindAppProfileId(pushCommon.AppProfileType.PROFILE_TYPE_APPLICATION_ACCOUNT, profileId);
  }
  async clear(): Promise<void> {
    const profileId = this.pref.getSync('profileId', '') as string;
    const hasToken = this.pref.getSync('hasToken', false) as boolean;
    if (!profileId && !hasToken) { return; }
    if (profileId) { try { await pushService.unbindAppProfileId(profileId); } catch (_) { /* Token deletion below also invalidates the old binding. */ } }
    await pushService.deleteToken();
    this.pref.putSync('profileId', ''); this.pref.putSync('hasToken', false); await this.pref.flush();
  }
}
