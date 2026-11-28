import { http } from '@kit.NetworkKit';
import { ApiClient } from '../network/ApiClient';

export interface CloudPushAccount { origin: string; token: string; userId: string; deviceId: string; enabled: boolean; }
export interface PushDevice {
  token(): Promise<string>;
  bind(profileId: string): Promise<void>;
  clear(): Promise<void>;
}
interface PushStatus { configured: boolean; profileId: string; }
interface PushResult { registered: boolean; }

// All SDK operations are serialized. An outgoing account must be unbound before
// a new account can register, even when an old request finishes after logout.
export class CloudPush {
  private revision: number = 0;
  private serial: Promise<string> = Promise.resolve('');
  private active: CloudPushAccount | null = null;
  private requestApi: ApiClient | null = null;
  private device: PushDevice;
  constructor(device: PushDevice) { this.device = device; }
  update(account: CloudPushAccount | null): Promise<string> {
    const revision = ++this.revision;
    this.requestApi?.cancelScope('push');
    this.serial = this.serial.catch((): string => '').then(async (): Promise<string> => {
      if (revision !== this.revision) { return ''; }
      return this.reconcile(account, revision);
    });
    return this.serial;
  }
  private client(account: CloudPushAccount): ApiClient {
    const api = new ApiClient(); api.baseURL = account.origin; api.token = account.token; return api;
  }
  private async unregister(account: CloudPushAccount): Promise<void> {
    const api = this.client(account); this.requestApi = api;
    try { await api.request<PushResult>('/push/device', http.RequestMethod.POST, JSON.stringify({ deviceId: account.deviceId, enabled: false }), 'push'); } catch (_) {}
  }
  private async reconcile(account: CloudPushAccount | null, revision: number): Promise<string> {
    const previous = this.active;
    const changed = !previous || !account || !account.enabled || previous.token !== account.token || previous.origin !== account.origin;
    if (changed) {
      this.active = null;
      // Clear the system binding first, so cached messages for an outgoing
      // account are rejected even if our server cannot currently be reached.
      let cleared = true;
      try { await this.device.clear(); } catch (_) { cleared = false; }
      if (previous) { await this.unregister(previous); }
      if (!account?.enabled) { if (account && !previous) { await this.unregister(account); } return cleared ? '好友消息提醒已关闭' : '提醒正在关闭，请联网后重试'; }
      if (!cleared) { return '离线提醒暂不可用，请稍后重试'; }
    }
    if (!account || revision !== this.revision) { return ''; }
    const api = this.client(account);
    this.requestApi = api;
    try {
      const status = await api.request<PushStatus>('/push/status', http.RequestMethod.GET, '', 'push');
      if (revision !== this.revision) { return ''; }
      if (!status.configured) { return '离线提醒尚未开通，当前仅支持前台提醒'; }
      if (!/^[a-f0-9]{64}$/.test(status.profileId)) { throw new Error('通知账号校验失败'); }
      this.active = account;
      const token = await this.device.token();
      if (revision !== this.revision) { return ''; }
      await this.device.bind(status.profileId);
      if (revision !== this.revision) { return ''; }
      const result = await api.request<PushResult>('/push/device', http.RequestMethod.POST, JSON.stringify({ deviceId: account.deviceId, token: token, enabled: true }), 'push');
      if (revision !== this.revision) { return ''; }
      return result.registered ? '已开启前台与离线好友消息提醒' : '离线提醒暂不可用，请稍后重试';
    } catch (_) { return '离线提醒连接失败，将在重新连接时重试'; }
  }
}
