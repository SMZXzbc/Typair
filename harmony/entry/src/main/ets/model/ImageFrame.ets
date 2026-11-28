import { image } from '@kit.ImageKit';

// PixelMap is a native handle. Share this observed holder with @ObjectLink;
// @Prop would deep-copy the handle and lose its native implementation.
@Observed
export class ImageFrame {
  bitmap: image.PixelMap | null = null;
  revision: number = 0;
  set(bitmap: image.PixelMap | null): void {
    this.bitmap = bitmap;
    ++this.revision;
  }
}
