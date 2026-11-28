import { AnimatorResult } from '@kit.ArkUI';
import { StickerPlacement, StickerTrailPoint } from '../model/Models';
import { StickerRect } from '../model/StickerDragState';
import { resampleTrail, sampleTrail } from '../model/StickerFlight';
import { stickerFile, stickerLabel } from '../model/ChatCatalog';

function paint(context: CanvasRenderingContext2D, points: StickerTrailPoint[], progress: number, alpha: number): void {
  const end=Math.floor(progress*(points.length-1)),first=Math.max(1,end-14);context.lineCap='round';context.lineJoin='round';
  for(let i=first;i<=end;i++) {context.beginPath();context.moveTo(points[i-1].x,points[i-1].y);context.lineTo(points[i].x,points[i].y);context.strokeStyle=`rgba(156,135,219,${alpha*0.23*(i-Math.max(0,end-14))/14})`;context.lineWidth=2.4;context.stroke();}
}
@Component
export struct ChatStickerTrace {
  @Prop @Watch('draw') points: StickerTrailPoint[] = [];
  @Prop widthValue: number = 360;
  @Prop heightValue: number = 600;
  private context: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private timer: number = -1;
  private draw(): void {
    clearTimeout(this.timer);this.context.clearRect(0,0,this.widthValue,this.heightValue);
    paint(this.context,this.points.map((p: StickerTrailPoint): StickerTrailPoint => ({x:p.x*this.widthValue,y:p.y*this.heightValue})),1,1);
    this.timer=setTimeout(() => {this.context.clearRect(0,0,this.widthValue,this.heightValue);},650);
  }
  aboutToDisappear(): void {clearTimeout(this.timer);}
  build() {Canvas(this.context).width('100%').height('100%').onReady(() => {this.draw();}).hitTestBehavior(HitTestMode.None)}
}

@Component
export struct ChatStickerFlight {
  @Prop stickerId: string = '';
  @Prop @Watch('restart') serial: number = 0;
  @Prop point: StickerPlacement | null = null;
  @Prop fromOwn: boolean = true;
  @Prop @Watch('restart') reduced: boolean = false;
  @Prop @Watch('geometryChanged') scene: StickerRect = {x:0,y:0,width:360,height:600};
  @Prop @Watch('geometryChanged') destination: StickerRect = {x:0,y:0,width:156,height:174};
  @Prop origin: StickerRect = {x:0,y:0,width:360,height:300};
  @State private imageX: number = 0;
  @State private imageY: number = 0;
  @State private alpha: number = 0;
  @State private scaleValue: number = 1;
  private context: CanvasRenderingContext2D = new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private flightAnimator: AnimatorResult | null = null;
  private timer: number = -1;
  private points: StickerTrailPoint[] = [];
  private lastGeometry: string = '';
  private generation: number = 0;
  aboutToAppear(): void {this.restart();}
  aboutToDisappear(): void {this.cancel();}
  private cancel(): void {++this.generation;this.flightAnimator?.cancel();this.flightAnimator=null;clearTimeout(this.timer);}
  private geometryKey(): string {return `${this.scene.x},${this.scene.y},${this.scene.width},${this.scene.height},${this.destination.x},${this.destination.y},${this.destination.width},${this.destination.height}`;}
  private geometryChanged(): void {if(this.lastGeometry && this.lastGeometry !== this.geometryKey()) {this.cancel();this.alpha=0;this.context.clearRect(0,0,this.scene.width,this.scene.height);}}
  private imageSize(): number {return this.destination.width<100?40:112;}
  private restart(): void {
    this.cancel();this.alpha=0;const generation=this.generation;this.timer=setTimeout(() => {if(generation===this.generation) {this.start();}},16);
  }
  private start(): void {
    this.lastGeometry=this.geometryKey();
    const generation=this.generation,size=this.imageSize(),end: StickerTrailPoint={x:this.destination.x-this.scene.x+this.destination.width/2,y:this.destination.y-this.scene.y+this.destination.height/2};
    let points: StickerTrailPoint[]=(this.point?.trail||[]).map((p: StickerTrailPoint): StickerTrailPoint => ({x:p.x*this.scene.width,y:(this.fromOwn?p.y:1-p.y)*this.scene.height}));
    if(points.length<2) {const start: StickerTrailPoint={x:this.origin.x-this.scene.x+this.origin.width*0.3,y:this.origin.y-this.scene.y+this.origin.height*0.65};points=[];for(let i=0;i<32;i++) {const t=i/31;points.push({x:start.x+(end.x-start.x)*t+Math.sin(Math.PI*t)*55,y:start.y+(end.y-start.y)*t});}}
    this.points=resampleTrail([...points,end],64);this.context.clearRect(0,0,this.scene.width,this.scene.height);
    const first=this.reduced?end:this.points[0];this.imageX=first.x-size/2;this.imageY=first.y-size/2;this.scaleValue=this.reduced?1:0.82;this.alpha=this.reduced?0:1;
    if(this.reduced) {this.getUIContext().animateTo({duration:150,curve:Curve.EaseOut},() => {this.alpha=1;});}
    else {
      this.flightAnimator=this.getUIContext().createAnimator({duration:1000,easing:'linear',delay:0,fill:'forwards',direction:'normal',iterations:1,begin:0,end:1});
      this.flightAnimator.onFrame=(progress: number) => {if(generation!==this.generation) {return;}const t=Math.min(1,progress*1000/680),p=sampleTrail(this.points,t);this.imageX=p.x-size/2;this.imageY=p.y-size/2;this.scaleValue=0.82+0.18*t;this.context.clearRect(0,0,this.scene.width,this.scene.height);paint(this.context,this.points,t,Math.max(0,1-Math.max(0,progress*1000-680)/320));};
      this.flightAnimator.play();
    }
    this.timer=setTimeout(() => {if(generation===this.generation) {this.getUIContext().animateTo({duration:450,curve:Curve.EaseInOut},() => {this.alpha=0;});}},this.reduced?2350:2880);
  }
  build() {
    Stack({alignContent:Alignment.TopStart}) {
      Canvas(this.context).width('100%').height('100%')
      Image($rawfile(`stickers/${stickerFile(this.stickerId)}`)).width(this.imageSize()).height(this.imageSize()).objectFit(ImageFit.Contain)
        .position({x:this.imageX,y:this.imageY}).scale({x:this.scaleValue,y:this.scaleValue}).opacity(this.alpha)
    }.width('100%').height('100%').hitTestBehavior(HitTestMode.None).accessibilityText(`飞来${stickerLabel(this.stickerId)}`)
  }
}
