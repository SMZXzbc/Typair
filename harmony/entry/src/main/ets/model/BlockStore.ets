import { ChatStore } from './ChatStore';
import { Ok, User } from './Models';

export interface BlockedUser { user: User; createdAt: string; }
interface BlockList { blocks: BlockedUser[]; }
interface BlockChange { userId: string; blocked: boolean; }

@Observed
export class BlockStore {
  panel: boolean = false;
  targetId: string = '';
  targetName: string = '';
  blocks: BlockedUser[] = [];
  busy: boolean = false;
  loading: boolean = false;
  error: string = '';
  notice: string = '';
  private request: number = 0;
  private chat: ChatStore;

  constructor(chat: ChatStore) { this.chat = chat; }

  reset(): void {
    ++this.request;
    this.panel = false; this.targetId = ''; this.targetName = ''; this.blocks = [];
    this.busy = false; this.loading = false; this.error = ''; this.notice = '';
  }

  open(user: User | null = null): void {
    if (!this.chat.user || user?.id === this.chat.user.id) { return; }
    this.targetId = user?.id || '';
    this.targetName = user?.nickname || '';
    this.notice = '';
    this.panel = true;
    this.load();
  }

  async load(): Promise<void> {
    if (!this.chat.user) { return; }
    const request = ++this.request, session = this.chat.sessionRevision();
    this.loading = true; this.error = '';
    try {
      const result = await this.chat.profileRequest<BlockList>('/safety/blocks');
      if (request === this.request && session === this.chat.sessionRevision()) { this.blocks = result.blocks; }
    } catch (error) {
      if (request === this.request && session === this.chat.sessionRevision()) {
        this.error = (error as Error).message || '暂时无法读取拉黑名单';
      }
    } finally {
      if (request === this.request && session === this.chat.sessionRevision()) { this.loading = false; }
    }
  }

  isBlocked(id: string): boolean { return this.blocks.some((item: BlockedUser) => item.user.id === id); }

  async change(id: string, blocked: boolean): Promise<void> {
    if (this.busy || !id || !this.chat.user) { return; }
    const session = this.chat.sessionRevision(), body: BlockChange = { userId: id, blocked: blocked };
    this.busy = true; this.error = '';
    try {
      await this.chat.socialRequest<Ok>('/safety/blocks', JSON.stringify(body));
      if (session !== this.chat.sessionRevision()) { return; }
      this.notice = blocked ? '已拉黑，可在拉黑名单中解除' : '已解除拉黑';
      this.chat.onBlocksChanged(id, blocked);
    } catch (error) {
      if (session === this.chat.sessionRevision()) { this.error = (error as Error).message || '操作未完成'; }
    } finally {
      if (session === this.chat.sessionRevision()) { this.busy = false; }
    }
  }
}
