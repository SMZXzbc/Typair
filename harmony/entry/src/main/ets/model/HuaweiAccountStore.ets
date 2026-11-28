import { ChatStore } from './ChatStore';
import { HuaweiAvailability, HuaweiBinding, HuaweiResetBody } from './HuaweiAccount';
import { Ok } from './Models';

@Observed
export class HuaweiAccountStore {
  configured: boolean = false;
  bound: boolean = false;
  boundAt: string | null = null;
  loading: boolean = false;
  busy: boolean = false;
  error: string = '';
  notice: string = '';
  private revision: number = 0;
  private active: boolean = true;
  private chat: ChatStore;
  constructor(chat: ChatStore) { this.chat = chat; }
  dispose(): void { this.active = false; ++this.revision; }
  async load(): Promise<void> {
    const revision = ++this.revision, session = this.chat.sessionRevision(), signedIn = !!this.chat.user;
    this.loading = true; this.error = '';
    try {
      if (signedIn) {
        const result = await this.chat.socialRequest<HuaweiBinding>('/account/huawei');
        if (!this.active || revision !== this.revision || session !== this.chat.sessionRevision()) { return; }
        this.configured = result.configured; this.bound = result.bound; this.boundAt = result.boundAt;
      } else {
        const result = await this.chat.socialRequest<HuaweiAvailability>('/auth/huawei/status');
        if (!this.active || revision !== this.revision || session !== this.chat.sessionRevision()) { return; }
        this.configured = result.configured;
      }
    } catch (_) {
      if (this.active && revision === this.revision && session === this.chat.sessionRevision()) { this.error = '暂时无法读取华为账号服务，请重试'; }
    } finally { if (revision === this.revision) { this.loading = false; } }
  }
  async bind(password: string, unbind: boolean = false): Promise<boolean> {
    if (this.busy || !this.active || !this.chat.user) { return false; }
    if (!password) { this.error = '请输入当前 Typair 登录密码'; return false; }
    const revision = ++this.revision, session = this.chat.sessionRevision();
    this.busy = true; this.error = ''; this.notice = '';
    const current = (): boolean => this.active && revision === this.revision && session === this.chat.sessionRevision() && !!this.chat.user;
    try {
      const proof = await this.chat.acquireHuaweiProof(unbind ? 'unbind' : 'bind', password, current);
      if (!proof || !current()) { return false; }
      if (unbind) {
        await this.chat.socialRequest<Ok>('/account/huawei/unbind', JSON.stringify(proof));
        if (!current()) { return false; }
        const leaving = this.chat.logout(false), signedOut = this.chat.sessionRevision();
        await leaving;
        if (!this.chat.user && signedOut === this.chat.sessionRevision()) { this.chat.notice = '华为账号已解绑，请使用 Typair ID 和密码登录'; }
      } else {
        const result = await this.chat.socialRequest<HuaweiBinding>('/account/huawei/bind', JSON.stringify(proof));
        if (!current()) { return false; }
        this.bound = result.bound; this.boundAt = result.boundAt; this.configured = result.configured;
        this.notice = '已绑定，可使用华为账号登录或找回密码';
      }
      return true;
    } catch (error) { if (current()) { this.error = (error as Error).message || '操作未完成，请重新验证'; } return false; }
    finally { if (revision === this.revision) { this.busy = false; } }
  }
  async resetPassword(username: string, password: string, confirmation: string): Promise<boolean> {
    if (this.busy || !this.active || this.chat.user) { return false; }
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username.trim())) { this.error = '请输入要找回的 Typair ID'; return false; }
    if (password.length < 8 || password.length > 128) { this.error = '新密码需为 8–128 位'; return false; }
    if (password !== confirmation) { this.error = '两次输入的新密码不一致'; return false; }
    const revision = ++this.revision, session = this.chat.sessionRevision();
    this.busy = true; this.error = ''; this.notice = '';
    const current = (): boolean => this.active && revision === this.revision && session === this.chat.sessionRevision() && !this.chat.user;
    try {
      const proof = await this.chat.acquireHuaweiProof('reset', '', current);
      if (!proof || !current()) { return false; }
      const body: HuaweiResetBody = { challengeId: proof.challengeId, idToken: proof.idToken, username: username.trim(), newPassword: password };
      await this.chat.socialRequest<Ok>('/auth/huawei/reset', JSON.stringify(body));
      if (!current()) { return false; }
      this.chat.notice = '密码已重设，请使用新密码登录';
      return true;
    } catch (error) { if (current()) { this.error = (error as Error).message || '密码未能重设，请重新验证'; } return false; }
    finally { if (revision === this.revision) { this.busy = false; } }
  }
}
