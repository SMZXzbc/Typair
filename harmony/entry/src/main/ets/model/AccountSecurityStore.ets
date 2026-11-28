import { ChatStore } from './ChatStore';
import { Ok } from './Models';
import { ApiFailure } from '../network/ApiClient';
import { HuaweiBinding } from './HuaweiAccount';

export interface LoginRecord { id: string; client: string; createdAt: string; current: boolean; }
export interface AccountSecurity { username: string; createdAt: string; currentLoginAt: string | null; records: LoginRecord[]; huawei?: HuaweiBinding; }
interface PasswordChange { currentPassword: string; newPassword: string; }
interface CloseAccount { currentPassword: string; confirmation: string; }

@Observed
export class AccountSecurityStore {
  data: AccountSecurity | null = null;
  loading: boolean = false;
  busy: boolean = false;
  error: string = '';
  private request: number = 0;
  private chat: ChatStore;
  constructor(chat: ChatStore) { this.chat = chat; }
  reset(): void { ++this.request; this.data = null; this.loading = false; this.error = ''; }
  async load(): Promise<void> {
    const request = ++this.request, session = this.chat.sessionRevision();
    if (!this.chat.user) { return; }
    this.loading = true; this.error = '';
    try {
      const result = await this.chat.profileRequest<AccountSecurity>('/account/security');
      if (request === this.request && session === this.chat.sessionRevision() && this.chat.user) { this.data = result; }
    } catch (error) {
      if (request === this.request && session === this.chat.sessionRevision()) {
        this.error = error instanceof ApiFailure && error.status === 404 ? '当前服务尚未更新，请更新本地服务后重试' : (error as Error).message || '暂时无法读取登录记录';
      }
    } finally { if (request === this.request) { this.loading = false; } }
  }
  async changePassword(current: string, next: string, confirmation: string): Promise<void> {
    if (!current) { this.error = '请输入当前密码'; return; }
    if (next.length < 8 || next.length > 128) { this.error = '新密码需为 8–128 位'; return; }
    if (next !== confirmation) { this.error = '两次输入的新密码不一致'; return; }
    if (next === current) { this.error = '新密码不能与当前密码相同'; return; }
    const body: PasswordChange = { currentPassword: current, newPassword: next };
    await this.commit('/account/password', JSON.stringify(body), '密码已更新，请使用新密码登录');
  }
  async closeAccount(password: string, confirmation: string): Promise<void> {
    if (!password || confirmation !== this.chat.user?.username) { this.error = '请输入当前密码和完整的 Typair ID'; return; }
    const body: CloseAccount = { currentPassword: password, confirmation: confirmation };
    await this.commit('/account/close', JSON.stringify(body), '账号已注销');
  }
  private async commit(path: string, body: string, notice: string): Promise<void> {
    if (this.busy || !this.chat.user) { return; }
    const session = this.chat.sessionRevision(), request = this.request;
    this.busy = true; this.error = '';
    try {
      await this.chat.socialRequest<Ok>(path, body);
      if (session !== this.chat.sessionRevision() || !this.chat.user) { return; }
      const leaving = this.chat.logout(false), signedOut = this.chat.sessionRevision();
      await leaving;
      if (signedOut === this.chat.sessionRevision() && !this.chat.user) { this.chat.notice = notice; }
    } catch (error) {
      if (session === this.chat.sessionRevision() && request === this.request) {
        this.error = error instanceof ApiFailure && error.status === 404 ? '当前服务尚未更新，请更新本地服务后重试' : (error as Error).message || '操作未完成，请重试';
      }
    } finally { this.busy = false; }
  }
}
