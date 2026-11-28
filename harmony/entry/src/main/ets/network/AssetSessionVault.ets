import { asset } from '@kit.AssetStoreKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { SavedSession, SessionVault } from '../model/Continuity';

// The bearer belongs to this app/device. Never store passwords, drafts or rooms.
export class AssetSessionVault implements SessionVault {
  private alias: Uint8Array = new util.TextEncoder().encodeInto('typair.session.v1');
  read(): SavedSession | null {
    const query: asset.AssetMap = new Map();
    query.set(asset.Tag.ALIAS, this.alias);
    query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
    try {
      const rows = asset.querySync(query);
      if (!rows.length) { return null; }
      const bytes = rows[0].get(asset.Tag.SECRET) as Uint8Array;
      return JSON.parse(util.TextDecoder.create('utf-8').decodeToString(bytes)) as SavedSession;
    } catch (error) {
      if ((error as BusinessError).code === 24000002) { return null; }
      throw new Error('暂时无法读取安全登录信息，请解锁手机后重试');
    }
  }
  write(session: SavedSession): void {
    const values: asset.AssetMap = new Map();
    values.set(asset.Tag.ALIAS, this.alias);
    values.set(asset.Tag.SECRET, new util.TextEncoder().encodeInto(JSON.stringify(session)));
    values.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_FIRST_UNLOCKED);
    values.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER);
    values.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE);
    asset.addSync(values);
  }
  clear(): void {
    const query: asset.AssetMap = new Map(); query.set(asset.Tag.ALIAS, this.alias);
    try { asset.removeSync(query); }
    catch (error) { if ((error as BusinessError).code !== 24000002) { throw new Error('安全登录信息暂时无法清理'); } }
  }
}
