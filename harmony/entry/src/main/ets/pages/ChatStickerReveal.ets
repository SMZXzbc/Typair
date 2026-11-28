import { stickerFile, stickerLabel } from '../model/ChatCatalog';

// A fixed overlay. It neither changes card height nor handles pointer events.
@Component
export struct ChatStickerReveal {
  @Prop stickerId: string = '';
  @Prop @Watch('restart') serial: number = 0;
  @Prop source: string = '';
  @Prop count: number = 1;
  @Prop @Watch('restart') reduced: boolean = false;
  @Prop compact: boolean = false;
  @State imageAlpha: number = 0;
  @State imageScale: number = 0.96;
  @State imageBlur: number = 6;
  @State haloAlpha: number = 0;
  @State haloScale: number = 1;
  @State labelAlpha: number = 0;
  private timers: number[] = [];
  private generation: number = 0;
  aboutToAppear(): void { this.restart(); }
  aboutToDisappear(): void { this.cancel(); }
  private cancel(): void { ++this.generation; this.timers.forEach((timer: number) => clearTimeout(timer)); this.timers = []; }
  private later(delay: number, operation: () => void): void {
    const generation = this.generation;
    this.timers.push(setTimeout(() => { if (generation === this.generation) { operation(); } }, delay));
  }
  private restart(): void {
    this.cancel();
    this.imageAlpha = 0; this.imageScale = this.reduced ? 1 : 0.96; this.imageBlur = this.reduced ? 0 : 6;
    this.haloAlpha = 0; this.haloScale = 1; this.labelAlpha = 0;
    const appear = this.reduced ? 350 : 850;
    // Commit the initial frame before beginning the reveal.
    this.later(16, () => {
      this.getUIContext().animateTo({ duration: appear, curve: Curve.EaseInOut }, () => { this.imageAlpha = 1; this.imageScale = 1; this.imageBlur = 0; });
      this.later(appear, () => {
        this.getUIContext().animateTo({ duration: 150, curve: Curve.EaseOut }, () => { this.labelAlpha = 1; });
        this.getUIContext().animateTo({ duration: 375, curve: Curve.EaseInOut }, () => { this.haloAlpha = 0.68; this.haloScale = this.reduced ? 1 : 1.07; });
        this.later(375, () => { this.getUIContext().animateTo({ duration: 375, curve: Curve.EaseInOut }, () => { this.haloAlpha = 0; this.haloScale = this.reduced ? 1 : 1.14; }); });
      });
      this.later(appear + 2200, () => { this.getUIContext().animateTo({ duration: 550, curve: Curve.EaseInOut }, () => { this.imageAlpha = 0; this.labelAlpha = 0; }); });
    });
  }
  build() {
    Stack({ alignContent: Alignment.Center }) {
      Column().width(this.compact ? 44 : 130).height(this.compact ? 44 : 130).borderRadius(100)
        .backgroundColor('#08D6D5FF')
        .shadow({ radius: this.compact ? 5 : 11, color: '#88C7C0F5', offsetX: 0, offsetY: 0 })
        .opacity(this.haloAlpha).scale({ x: this.haloScale, y: this.haloScale })
      Image($rawfile(`stickers/${stickerFile(this.stickerId)}`)).width(this.compact ? 40 : 112).height(this.compact ? 40 : 112).objectFit(ImageFit.Contain)
        .opacity(this.imageAlpha).scale({ x: this.imageScale, y: this.imageScale }).blur(this.imageBlur)
      if (!this.compact) {
        Text(`${this.source}送来${stickerLabel(this.stickerId)}`).fontSize(11).fontColor('#82709E').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width(156).textAlign(TextAlign.Center).align(Alignment.Top).opacity(this.labelAlpha)
      }
      if (this.count > 1) { Text(`×${this.count}`).fontSize(this.compact ? 10 : 12).fontColor('#7964A8').align(Alignment.BottomEnd).opacity(this.imageAlpha) }
    }.width(this.compact ? 54 : 156).height(this.compact ? 54 : 174).hitTestBehavior(HitTestMode.None)
      .accessibilityText(`${this.source}送来${stickerLabel(this.stickerId)}${this.count > 1 ? `，${this.count}次` : ''}`)
  }
}
