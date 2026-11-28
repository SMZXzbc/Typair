import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import { geoLocationManager } from '@kit.LocationKit';
import { ChatLocation } from '../model/Models';

// One foreground fix, requested only after the user taps Location. Nothing is
// sent until the user confirms the preview; no background subscription exists.
export async function currentLocation(context: common.UIAbilityContext): Promise<ChatLocation> {
  const permission = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(context,
    ['ohos.permission.APPROXIMATELY_LOCATION', 'ohos.permission.LOCATION']);
  if (permission.authResults[0] !== 0) { throw new Error('未获得位置权限，可以授权后再试'); }
  try {
    const point = await geoLocationManager.getCurrentLocation({ timeoutMs: 8000 });
    if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) || Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180) {
      throw new Error('位置信息暂不可用');
    }
    return { latitude: point.latitude, longitude: point.longitude, accuracy: Math.min(100000, Math.max(0, point.accuracy || 0)), label: '我的位置' };
  } catch (_) { throw new Error('暂时无法定位，请确认系统定位服务已开启后重试'); }
}
export async function openLocation(context: common.UIAbilityContext, point: ChatLocation): Promise<void> {
  if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) || Math.abs(point.latitude)>90 || Math.abs(point.longitude)>180) { return; }
  await context.startAbility({ action: 'ohos.want.action.viewData', uri: `geo:${point.latitude},${point.longitude}?q=${point.latitude},${point.longitude}` });
}
