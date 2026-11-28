import { image } from '@kit.ImageKit';
import { ImageFrame } from '../model/ImageFrame';
@Component
export struct ZoomImage {
  @ObjectLink @Watch('reset') frame: ImageFrame;
  @Prop @Watch('reset') mediaKey: string = '';
  onStep: (direction: number) => void = () => {};
  @State zoom: number = 1;
  @State x: number = 0;
  @State y: number = 0;
  @State widthValue: number = 320;
  @State heightValue: number = 480;
  @State imageRatio: number = 1;
  private startZoom: number = 1;
  private startX: number = 0;
  private startY: number = 0;
  private sequence: number = 0;
  aboutToAppear(): void { this.reset(); }
  aboutToDisappear(): void { ++this.sequence; }
  private reset(): void {
    this.zoom = 1; this.x = 0; this.y = 0; const sequence = ++this.sequence;
    const bitmap = this.frame.bitmap;
    if (!bitmap) { this.imageRatio = 1; return; }
    try {
      bitmap.getImageInfo().then((info: image.ImageInfo) => {
        if (sequence === this.sequence && this.frame.bitmap === bitmap) {
          this.imageRatio = info.size.width / Math.max(1, info.size.height); this.clamp();
        }
      }).catch(() => {});
    } catch (_) { this.imageRatio = 1; }
  }
  private clamp(): void {
    const drawWidth = Math.min(this.widthValue, this.heightValue * this.imageRatio);
    const drawHeight = Math.min(this.heightValue, this.widthValue / this.imageRatio);
    const maxX = Math.max(0, (drawWidth * this.zoom - this.widthValue) / 2), maxY = Math.max(0, (drawHeight * this.zoom - this.heightValue) / 2);
    this.x = Math.max(-maxX, Math.min(maxX, this.x)); this.y = Math.max(-maxY, Math.min(maxY, this.y));
  }
  build() {
    Stack() {
      if (this.frame.bitmap) {
        Image(this.frame.bitmap).width('100%').height('100%').objectFit(ImageFit.Contain).draggable(false)
          .scale({ x: this.zoom, y: this.zoom }).translate({ x: this.x, y: this.y })
      }
    }.width('100%').layoutWeight(1).clip(true)
      .onAreaChange((_old: Area, area: Area) => { const width = Number(area.width), height = Number(area.height); if (width !== this.widthValue || height !== this.heightValue) { this.widthValue = width; this.heightValue = height; this.clamp(); } })
      .gesture(GestureGroup(GestureMode.Parallel,
        PinchGesture().onActionStart(() => { this.startZoom = this.zoom; }).onActionUpdate((event: GestureEvent) => { this.zoom = Math.max(1, Math.min(4, this.startZoom * event.scale)); this.clamp(); }),
        PanGesture({ fingers: 1 }).onActionStart(() => { this.startX = this.x; this.startY = this.y; }).onActionUpdate((event: GestureEvent) => { if (this.zoom > 1) { this.x = this.startX + event.offsetX; this.y = this.startY + event.offsetY; this.clamp(); } }).onActionEnd((event: GestureEvent) => { if (this.zoom === 1 && Math.abs(event.offsetX) > 80 && Math.abs(event.offsetY) < Math.abs(event.offsetX) * 0.5) { this.onStep(event.offsetX < 0 ? 1 : -1); } }),
        TapGesture({ count: 2 }).onAction(() => { this.zoom = this.zoom > 1 ? 1 : 2; this.x = 0; this.y = 0; this.clamp(); })
      ))
  }
}
