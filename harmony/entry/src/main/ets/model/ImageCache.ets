import { image } from '@kit.ImageKit';

class CachedImage {
  pixel: image.PixelMap | null = null;
  bytes: number = 0;
  users: number = 0;
  stale: boolean = false;
  used: number = 0;
}

export class ImageLease {
  pixel: image.PixelMap;
  private finish: () => void;
  private released: boolean = false;
  constructor(pixel: image.PixelMap, finish: () => void) { this.pixel = pixel; this.finish = finish; }
  release(): void { if (!this.released) { this.released = true; this.finish(); } }
}

// A cache eviction may never release a bitmap that is still displayed. Leases
// also cover callers waiting for a shared decode. Only two decodes run at once.
export class ImageCache {
  private read: (id: string, edge: number) => Promise<ArrayBuffer>;
  private budget: number;
  private cancelRead: () => void;
  private generation: number = 0;
  private clock: number = 0;
  private entries: Map<string, CachedImage> = new Map();
  private pending: Map<string, Promise<image.PixelMap>> = new Map();
  private running: number = 0;
  private queue: Array<() => void> = [];
  constructor(read: (id: string, edge: number) => Promise<ArrayBuffer>, budget: number = 24 * 1024 * 1024, cancelRead: () => void = () => {}) { this.read = read; this.budget = budget; this.cancelRead = cancelRead; }

  async acquire(id: string, edge: number = 256): Promise<ImageLease> {
    const size = edge <= 128 ? 128 : edge <= 256 ? 256 : edge <= 512 ? 512 : 1600;
    const key = `${id}:${size}`, generation = this.generation;
    let entry = this.entries.get(key);
    if (!entry) { entry = new CachedImage(); this.entries.set(key, entry); }
    const held = entry; ++held.users; held.used = ++this.clock;
    let task = this.pending.get(key);
    try {
      if (!held.pixel && !task) {
        task = this.load(id, size, generation, held); this.pending.set(key, task);
      }
      const pixel = held.pixel || await task!;
      if (generation !== this.generation || held.stale) { throw new Error('图片访问已更新'); }
      this.prune();
      return new ImageLease(pixel, () => { --held.users; this.releaseStale(held); this.prune(); });
    } catch (error) {
      --held.users; held.stale = true;
      if (this.entries.get(key) === held) { this.entries.delete(key); }
      this.releaseStale(held); throw new Error((error as Error).message || '图片读取失败');
    } finally { if ((held.pixel || held.stale) && this.pending.get(key) === task) { this.pending.delete(key); } }
  }

  private async load(id: string, edge: number, generation: number, entry: CachedImage): Promise<image.PixelMap> {
    if (this.running >= 2) { await new Promise<void>((resolve: () => void) => { this.queue.push(resolve); }); }
    else { ++this.running; }
    try {
      if (generation !== this.generation) { throw new Error('图片读取已取消'); }
      const bytes = await this.read(id, edge);
      if (generation !== this.generation) { throw new Error('图片读取已取消'); }
      const source = image.createImageSource(bytes);
      try {
        const info = await source.getImageInfo();
        const scale = Math.min(1, edge / Math.max(info.size.width, info.size.height));
        const size: image.Size = { width: Math.max(1, Math.round(info.size.width * scale)), height: Math.max(1, Math.round(info.size.height * scale)) };
        const pixel = await source.createPixelMap({ desiredSize: size });
        if (generation !== this.generation || entry.stale) { pixel.release(); throw new Error('图片读取已取消'); }
        entry.pixel = pixel; entry.bytes = size.width * size.height * 4; return pixel;
      } finally { source.release(); }
    } finally { const next = this.queue.shift(); if (next) { next(); } else { --this.running; } }
  }

  private releaseStale(entry: CachedImage): void {
    if (entry.stale && entry.users === 0 && entry.pixel) { const pixel = entry.pixel; entry.pixel = null; pixel.release(); }
  }
  private prune(): void {
    let bytes = 0; this.entries.forEach((entry: CachedImage) => { bytes += entry.bytes; });
    const candidates: string[] = [];
    this.entries.forEach((entry: CachedImage, key: string) => { if (entry.users === 0 && entry.pixel) { candidates.push(key); } });
    candidates.sort((a: string, b: string) => this.entries.get(a)!.used - this.entries.get(b)!.used);
    for (const key of candidates) {
      if (bytes <= this.budget && this.entries.size <= 48) { break; }
      const entry = this.entries.get(key)!; this.entries.delete(key); bytes -= entry.bytes; entry.stale = true; this.releaseStale(entry);
    }
  }
  clear(): void {
    ++this.generation; this.cancelRead(); this.entries.forEach((entry: CachedImage) => { entry.stale = true; this.releaseStale(entry); });
    this.entries.clear(); this.pending.clear();
  }
}
