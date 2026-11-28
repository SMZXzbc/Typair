import { image } from '@kit.ImageKit';
import { chat } from './ChatStore';
import { ImageCache, ImageLease } from './ImageCache';
import { ImageFrame } from './ImageFrame';
@Observed
export class ChatMediaStore {
  ids: string[] = []; index: number = 0;
  bitmap: image.PixelMap | null = null;
  frame: ImageFrame = new ImageFrame();
  loading: boolean = false; error: string = '';
  zoom: number = 1; x: number = 0; y: number = 0;
  private sequence: number = 0;
  private owner: string = '';
  private epoch: number = -1;
  private lease: ImageLease | null = null;
  private cache: ImageCache = new ImageCache((id: string, edge: number) => chat.chatBinary(id, edge), 24 * 1024 * 1024, () => { chat.cancelMediaReads('chat-media'); });
  private checkOwner(): void {
    const owner = chat.baseURL + ':' + (chat.user?.id || '');
    if (this.owner !== owner || this.epoch !== chat.chatMediaEpoch) { this.clear(); this.owner = owner; this.epoch = chat.chatMediaEpoch; }
  }
  async acquireMedia(id: string, edge: number = 256): Promise<ImageLease> { this.checkOwner(); return this.cache.acquire(id, edge); }
  async open(ids: string[], index: number): Promise<void> {
    this.checkOwner(); if (!ids.length || index < 0 || index >= ids.length) { return; } this.close();
    const sequence = this.sequence; this.ids = ids.slice(); this.index = index; this.loading = true;
    try { const lease = await this.acquireMedia(ids[index], 1600); if (sequence === this.sequence) { this.lease = lease; this.bitmap = lease.pixel; this.frame.set(lease.pixel); } else { lease.release(); } }
    catch (error) { if (sequence === this.sequence) { this.error = (error as Error).message || '图片暂不可用'; } }
    finally { if (sequence === this.sequence) { this.loading = false; } }
  }
  close(): void { ++this.sequence; this.ids = []; this.index = 0; this.bitmap = null; this.frame.set(null); this.lease?.release(); this.lease = null; this.loading = false; this.error = ''; this.zoom = 1; this.x = 0; this.y = 0; }
  clear(): void { this.close(); this.cache.clear(); }
}
export const chatMedia: ChatMediaStore = new ChatMediaStore();
