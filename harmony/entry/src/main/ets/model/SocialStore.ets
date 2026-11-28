import { util } from '@kit.ArkTS';
import { image } from '@kit.ImageKit';
import { ImageFrame } from './ImageFrame';
import { chat } from './ChatStore';
import { SocialProfile, ProfileMutation, ProfilePatch, SocialSearch, Topic, Media, Summary } from './SocialModels';
import { Envelope } from './Models';
import { ImageCache, ImageLease } from './ImageCache';

// Profile services only. Activity publishing, lists, notifications and polling were removed.
interface ProfileFrame { route: string; profileId: string; profile: SocialProfile | null; search: SocialSearch; query: string; }
@Observed
export class SocialStore {
  route: string = 'profile';
  profile: SocialProfile | null = null;
  ownProfile: SocialProfile | null = null;
  search: SocialSearch = { users: [], conversations: [], messages: [] };
  searchQuery: string = '';
  mediaEpoch: number = 0;
  viewerIds: string[] = [];
  viewerIndex: number = 0;
  viewerZoom: number = 1;
  viewerX: number = 0;
  viewerY: number = 0;
  viewerBitmap: image.PixelMap | null = null;
  viewerFrame: ImageFrame = new ImageFrame();
  viewerLoading: boolean = false;
  viewerError: string = '';
  busy: boolean = false;
  loading: boolean = false;
  error: string = '';
  notice: string = '';
  summary: Summary = { unreadNotifications: 0, unreadMessages: 0 };
  onBack: () => boolean = () => false;
  private epoch: number = 0;
  private navigationEpoch: number = 0;
  private profileId: string = '';
  private initialized: boolean = false;
  private expiryTimer: number = -1;
  private clearExpiry(): void { if (this.expiryTimer >= 0) { clearTimeout(this.expiryTimer); this.expiryTimer = -1; } }
  private armExpiry(profile: SocialProfile): void {
    this.clearExpiry(); const day = profile.chatCalendar?.today; if (!day) { return; }
    const delay = Date.parse(day + 'T00:00:00+08:00') + 86400000 - Date.now();
    if (delay > 0 && delay < 2147483000) { this.expiryTimer = setTimeout(() => { this.refresh().catch(() => {}); }, delay + 100); }
  }
  private viewerSequence: number = 0;
  private calendarTimer: number = -1;
  private scheduleCalendarRefresh(): void {
    if (this.calendarTimer >= 0 || chat.page !== 'social' || this.route !== 'profile') { return; }
    this.calendarTimer = setTimeout(() => { this.calendarTimer = -1; this.refresh().catch(() => {}); }, 350);
  }
  private viewerLease: ImageLease | null = null;
  private actions: Set<string> = new Set();
  private routeStack: string[] = [];
  private viewFrames: ProfileFrame[] = [];
  onRouteChange: (route: string) => void = () => {};
  private cache: ImageCache = new ImageCache((id: string, edge: number) => chat.profileMedia('/social/media/' + encodeURIComponent(id) + '?edge=' + edge), 24 * 1024 * 1024, () => { chat.cancelMediaReads('profile-media'); });

  initialize(): void {
    if (this.initialized) { return; } this.initialized = true;
    chat.onSocialSession = () => { this.reset(); };
    chat.onSocialChanged = () => { this.invalidate(); };
    chat.onProfileUpdated = () => { this.refresh().catch(() => {}); };
    chat.onCalendarChanged = () => { this.scheduleCalendarRefresh(); };
  }
  reset(): void {
    this.cancelView(); ++this.epoch; ++this.mediaEpoch; this.cache.clear(); this.actions.clear();
    this.route = 'profile'; this.profile = null; this.ownProfile = null; this.profileId = '';
    this.search = { users: [], conversations: [], messages: [] }; this.searchQuery = '';
    this.busy = false; this.error = ''; this.notice = ''; this.onBack = () => false;
  }
  cancelView(): void { if (this.calendarTimer >= 0) { clearTimeout(this.calendarTimer); this.calendarTimer = -1; } this.clearExpiry(); ++this.navigationEpoch; chat.cancelProfileReads(); this.loading = false; this.routeStack = []; this.viewFrames = []; this.closeMedia(); }
  push(route: string): void { if (route === this.route) { return; } this.clearExpiry(); this.routeStack.push(this.route); this.route = route; this.error = ''; this.onRouteChange(route); }
  back(): boolean {
    this.closeMedia(); ++this.navigationEpoch; chat.cancelProfileReads(); this.loading = false; this.error = '';
    const route = this.routeStack.pop(); if (route) { this.route = route; this.onRouteChange(route); if (route === 'profile' && this.profile) { this.armExpiry(this.profile); } return true; }
    const frame = this.viewFrames.pop(); if (frame) { this.route = frame.route; this.profileId = frame.profileId; this.profile = frame.profile; this.search = frame.search; this.searchQuery = frame.query; this.onRouteChange(this.route); if (this.route === 'profile') { this.refresh(); } return true; } return false;
  }
  isOwnProfile(): boolean { return !!chat.user && this.profileId === chat.user.id; }
  async openProfile(id: string): Promise<void> {
    const frames = this.viewFrames.slice();
    if (chat.page === 'social' && (this.route === 'search' || this.route === 'profile' && this.profileId !== id && !!this.profileId)) { frames.push({ route: this.route, profileId: this.profileId, profile: this.profile, search: this.search, query: this.searchQuery }); }
    this.cancelView(); this.viewFrames = frames.slice(-8); const nav = this.navigationEpoch, epoch = this.epoch;
    this.route = 'profile'; this.onRouteChange('profile'); this.profileId = id; this.profile = null; this.error = ''; this.loading = true;
    chat.showProfilePage();
    try {
      const result = await chat.profileRequest<SocialProfile>('/social/profiles/' + encodeURIComponent(id));
      if (nav !== this.navigationEpoch || epoch !== this.epoch || chat.page !== 'social') { return; }
      this.profile = result; this.armExpiry(result); if (id === chat.user?.id) { this.ownProfile = result; }
    } catch (error) { if (nav === this.navigationEpoch && epoch === this.epoch) { this.error = (error as Error).message || '资料暂不可用，请重试'; } }
    finally { if (nav === this.navigationEpoch && epoch === this.epoch) { this.loading = false; } }
  }
  async refresh(): Promise<void> {
    if (!chat.user || chat.page !== 'social' || this.route !== 'profile' || !this.profileId) { return; }
    const nav = this.navigationEpoch, epoch = this.epoch, id = this.profileId; this.loading = !this.profile;
    try { const result = await chat.profileRequest<SocialProfile>('/social/profiles/' + encodeURIComponent(id));
      if (nav === this.navigationEpoch && epoch === this.epoch && chat.page === 'social' && this.route === 'profile') { this.profile = result; this.armExpiry(result); if (id === chat.user?.id) { this.ownProfile = result; } }
    } catch (error) { if (nav === this.navigationEpoch && epoch === this.epoch && !this.profile) { this.error = (error as Error).message || '资料暂不可用，请重试'; } }
    finally { if (nav === this.navigationEpoch && epoch === this.epoch) { this.loading = false; } }
  }
  invalidate(): void {
    ++this.mediaEpoch; this.cache.clear(); this.closeMedia();
    if (this.profile?.user.id !== chat.user?.id) { this.profile = null; }
    this.viewFrames.forEach((frame: ProfileFrame) => { if (frame.profile?.user.id !== chat.user?.id) { frame.profile = null; } });
    this.refresh().catch(() => {});
  }
  async saveProfile(body: ProfileMutation | ProfilePatch, stayEditing: boolean = false): Promise<void> {
    const epoch = this.epoch, nav = this.navigationEpoch, owner = chat.user?.id;
    const result = await chat.socialRequest<SocialProfile>('/social/profile', JSON.stringify(body));
    if (epoch !== this.epoch || owner !== chat.user?.id) { return; }
    this.ownProfile = result; chat.updateProfileUser(result.user);
    if (nav !== this.navigationEpoch) { return; }
    this.profile = result; this.notice = stayEditing ? '' : '个人资料已保存';
  }
  async runSearch(query: string): Promise<void> {
    this.cancelView(); const nav = this.navigationEpoch, epoch = this.epoch;
    this.route = 'search'; this.onRouteChange('search'); this.searchQuery = query.trim(); this.search = { users: [], conversations: [], messages: [] }; this.error = ''; this.loading = true;
    chat.showProfilePage();
    try { const result = await chat.profileRequest<SocialSearch>('/social/search?query=' + encodeURIComponent(this.searchQuery));
      if (epoch === this.epoch && nav === this.navigationEpoch && chat.page === 'social') { this.search = result; }
    } catch (error) { if (epoch === this.epoch && nav === this.navigationEpoch) { this.error = (error as Error).message; } }
    finally { if (epoch === this.epoch && nav === this.navigationEpoch) { this.loading = false; } }
  }
  async topicReply(userId: string, topic: Topic): Promise<void> { await chat.openReference(userId, { type: 'topic', id: topic.id }, topic.text); }
  async acquireMedia(id: string, edge: number = 256): Promise<ImageLease> { return this.cache.acquire(id, edge); }
  closeMedia(): void {
    ++this.viewerSequence; this.viewerBitmap = null; this.viewerFrame.set(null); this.viewerLease?.release(); this.viewerLease = null;
    this.viewerIds = []; this.viewerIndex = 0; this.viewerZoom = 1; this.viewerX = 0; this.viewerY = 0; this.viewerLoading = false; this.viewerError = '';
  }
  async openMedia(ids: string[], index: number = 0): Promise<void> {
    if (!chat.user || !ids.length || index < 0 || index >= ids.length) { return; }
    this.closeMedia(); const sequence = this.viewerSequence;
    this.viewerIds = ids.slice(); this.viewerIndex = index; this.viewerLoading = true;
    try { const lease = await this.acquireMedia(ids[index], 1600);
      if (sequence === this.viewerSequence && chat.user) { this.viewerLease = lease; this.viewerBitmap = lease.pixel; this.viewerFrame.set(lease.pixel); } else { lease.release(); }
    } catch (error) { if (sequence === this.viewerSequence) { this.viewerError = (error as Error).message || '图片暂不可用，请重试'; } }
    finally { if (sequence === this.viewerSequence) { this.viewerLoading = false; } }
  }
  async stepMedia(direction: number): Promise<void> { await this.openMedia(this.viewerIds, this.viewerIndex + direction); }
  async upload(data: ArrayBuffer, purpose: string): Promise<Media> {
    if (purpose !== 'avatar' && purpose !== 'cover') { throw new Error('图片用途无效'); }
    const epoch = this.epoch, owner = chat.user?.id;
    const result = await chat.socialBinary('/social/media?purpose=' + purpose, data);
    if (epoch !== this.epoch || owner !== chat.user?.id) { throw new Error('账号已切换'); }
    const envelope = JSON.parse(util.TextDecoder.create('utf-8').decodeToString(new Uint8Array(result))) as Envelope<Media>;
    if (!envelope.data) { throw new Error(envelope.error?.message || '上传图片失败'); } return envelope.data;
  }
  async action(operation: () => Promise<void>, key: string = 'profile-edit'): Promise<void> {
    if (this.actions.has(key)) { return; } const epoch = this.epoch, nav = this.navigationEpoch;
    this.actions.add(key); this.busy = true; this.error = ''; this.notice = '';
    try { await operation(); } catch (error) { if (epoch === this.epoch && nav === this.navigationEpoch) { this.error = (error as Error).message || '操作失败，请重试'; } }
    finally { if (epoch === this.epoch) { this.actions.delete(key); this.busy = this.actions.size > 0; } }
  }
  dispose(): void { this.reset(); this.initialized = false; }
}
export const social: SocialStore = new SocialStore();
