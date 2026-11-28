import { Paper } from '../model/PaperTheme';
import { StartupState } from '../model/StartupState';

@Component
export struct TypairSplash {
  @ObjectLink clock: StartupState;
  @Prop @Watch('motionPreferenceChanged') reducedMotion: boolean = false;
  @State viewWidth: number = 360;
  @State viewHeight: number = 780;
  @State geometryReady: boolean = false;
  private geometryFallback: number = -1;
  private motionPreferenceChanged(): void { this.clock.setReducedMotion(this.reducedMotion); }
  private iconSize(): number { return Math.min(160, this.viewWidth * 0.36, this.viewHeight * 0.20); }
  private initialWordmarkWidth(): number { return Math.min(160, this.viewWidth * 0.36, this.viewHeight * 0.22); }
  private wordmarkWidth(): number { return this.initialWordmarkWidth() + (58 - this.initialWordmarkWidth()) * this.clock.wordmarkTravel(); }
  private wordmarkTop(): number {
    const start = this.viewHeight * 0.8845 - this.initialWordmarkWidth() * 176 / 498;
    return start + (12 - start) * this.clock.wordmarkTravel();
  }
  private wordmarkLeft(): number {
    const start = (this.viewWidth - this.initialWordmarkWidth()) / 2;
    return start + (22 - start) * this.clock.wordmarkTravel();
  }
  private showBrand(width: number, height: number): void {
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      this.viewWidth = width; this.viewHeight = height; this.geometryReady = true;
      clearTimeout(this.geometryFallback); this.geometryFallback = -1; this.clock.start(this.reducedMotion);
    }
  }
  aboutToDisappear(): void { clearTimeout(this.geometryFallback); }
  @Builder
  quoteHalf(second: boolean) {
    Stack({ alignContent: Alignment.TopStart }) {
      Image(second ? $r('app.media.typair_purple_half') : $r('app.media.typair_blue_half')).width(this.iconSize()).height(this.iconSize()).objectFit(ImageFit.Contain)
      Image(second ? $r('app.media.typair_quote_two') : $r('app.media.typair_quote_one')).width(this.iconSize()).height(this.iconSize()).objectFit(ImageFit.Contain)
        .translate({ x: (second ? 1 : -1) * this.clock.quotePulse(second) * this.iconSize() / 140,
          y: (second ? 1 : -1) * this.clock.quotePulse(second) * this.iconSize() / 140 })
    }.width(this.iconSize()).height(this.iconSize()).clip(false)
      .translate({ x: (second ? 1 : -1) * this.clock.separation() * this.iconSize() / 140,
        y: (second ? 1 : -1) * this.clock.separation() * this.iconSize() / 140 }).accessibilityLevel('no')
  }
  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      Stack({ alignContent: Alignment.TopStart }) { this.quoteHalf(false); this.quoteHalf(true) }
        .width(this.iconSize()).height(this.iconSize()).clip(false).opacity(this.clock.iconOpacity())
        .position({ x: (this.viewWidth - this.iconSize()) / 2, y: this.viewHeight * 0.4336 - this.iconSize() / 2 })
      Image($r('app.media.typair_wordmark')).width(this.wordmarkWidth()).height(this.wordmarkWidth() * 176 / 498)
        .objectFit(ImageFit.Contain).position({ x: this.wordmarkLeft(), y: this.wordmarkTop() }).accessibilityLevel('no')
    }.width('100%').height('100%').backgroundColor(Paper.canvas)
      .opacity(this.geometryReady ? this.clock.overlayOpacity() : 1)
      .accessibilityGroup(true).accessibilityText('Typair 启动中')
      .onAreaChange((_old: Area, area: Area) => { this.showBrand(Number(area.width), Number(area.height)); })
      .onAppear(() => {
        if (!this.geometryReady && this.geometryFallback < 0) {
          this.geometryFallback = setTimeout(() => { this.geometryFallback = -1; if (!this.geometryReady) { this.showBrand(this.viewWidth, this.viewHeight); } }, 250);
        }
      }).hitTestBehavior(HitTestMode.Block).focusable(false)
  }
}
