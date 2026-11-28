import { ChatStore } from './ChatStore';
import { SocialProfile, ProfilePatch } from './SocialModels';
import { User } from './Models';

@Observed
export class SettingsStore {
  loading: boolean = false;
  busy: boolean = false;
  onlineVisibility: string = '';
  error: string = '';
  notice: string = '';
  private chat: ChatStore;
  private revision: number = 0;
  private active: boolean = true;
  private onProfile: (profile: SocialProfile) => void;
  constructor(chat: ChatStore, onProfile: (profile: SocialProfile) => void = () => {}) {
    this.chat = chat; this.onProfile = onProfile;
  }
  dispose(): void { this.active = false; ++this.revision; }
  private current(session: number, revision: number): boolean {
    return this.active && session === this.chat.sessionRevision() && revision === this.revision && !!this.chat.user;
  }
  async setAnimations(enabled: boolean): Promise<void> {
    if (!this.chat.user || this.busy || this.chat.user.animations === enabled) { return; }
    const session = this.chat.sessionRevision(), revision = ++this.revision;
    const body: ProfilePatch = { animations: enabled };
    this.busy = true; this.error = '';
    try {
      const profile = await this.chat.socialRequest<SocialProfile>('/social/profile', JSON.stringify(body));
      if (session !== this.chat.sessionRevision() || !this.chat.user) { return; }
      const user = JSON.parse(JSON.stringify(this.chat.user)) as User;
      user.animations = profile.user.animations;
      this.chat.updateProfileUser(user);
    } catch (_) { if (this.current(session, revision)) { this.error = '界面动画保存失败，请重试'; } }
    finally { if (revision === this.revision) { this.busy = false; } }
  }
  async loadPrivacy(): Promise<void> {
    if (!this.chat.user || this.busy) { return; }
    const session = this.chat.sessionRevision(), revision = ++this.revision;
    this.loading = true; this.error = '';
    try {
      const profile = await this.chat.profileRequest<SocialProfile>('/social/profiles/' + encodeURIComponent(this.chat.user.id));
      if (!this.current(session, revision)) { return; }
      this.onlineVisibility = profile.visibility.online; this.onProfile(profile);
    } catch (error) { if (this.current(session, revision)) { this.error = (error as Error).message || '暂时无法读取隐私设置'; } }
    finally { if (revision === this.revision) { this.loading = false; } }
  }
  async saveOnlineVisibility(value: string): Promise<void> {
    if (this.busy || this.loading || !this.chat.user || !['public', 'friends', 'self'].includes(value) || value === this.onlineVisibility) { return; }
    const session = this.chat.sessionRevision(), revision = ++this.revision;
    this.busy = true; this.error = ''; this.notice = '';
    const body: ProfilePatch = { visibility: { online: value } };
    try {
      const profile = await this.chat.socialRequest<SocialProfile>('/social/profile', JSON.stringify(body));
      if (!this.current(session, revision)) { return; }
      this.onlineVisibility = profile.visibility.online; this.onProfile(profile); this.notice = '可见范围已保存';
    } catch (error) { if (this.current(session, revision)) { this.error = (error as Error).message || '保存未完成，请重试'; } }
    finally { if (revision === this.revision) { this.busy = false; } }
  }
  async reconnect(): Promise<void> {
    if (this.busy || !this.chat.user) { return; }
    const session = this.chat.sessionRevision(), revision = ++this.revision;
    this.busy = true; this.error = ''; this.notice = '';
    try {
      await this.chat.reconnectService();
      if (this.current(session, revision)) { this.notice = this.chat.connected ? '已连接' : '服务可用，正在恢复连接'; }
    } catch (error) { if (this.current(session, revision)) { this.error = (error as Error).message || '暂时无法连接，请稍后重试'; } }
    finally { if (revision === this.revision) { this.busy = false; } }
  }
}
