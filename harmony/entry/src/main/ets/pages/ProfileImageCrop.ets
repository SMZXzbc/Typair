import { image } from '@kit.ImageKit';
import { CropGeometry } from '../model/CropGeometry';
import { COVER_ASPECT } from '../model/ProfileBackgrounds';
import { MediaDraft, previewImage } from '../network/MediaTools';
@Component
export struct ProfileImageCrop {
  draft: MediaDraft = new MediaDraft();
  @Prop busy: boolean = false;
  @Prop error: string = '';
  onCancel: () => void = () => {};
  onConfirm: (zoom: number,x: number,y: number) => void = () => {};
  @State bitmap: image.PixelMap | null = null;
  @State loadError: string = '';
  @State widthValue: number = 360;
  @State heightValue: number = 480;
  @State frameWidth: number = 300;
  @State frameHeight: number = 300;
  @State drawWidth: number = 300;
  @State drawHeight: number = 300;
  @State shiftX: number = 0;
  @State shiftY: number = 0;
  private geometry: CropGeometry = new CropGeometry(1,1,300,300);
  private sequence: number = 0;
  private pinchZoom: number = 1;
  private previousPanX: number = 0;
  private previousPanY: number = 0;
  private resizeWidth: number = 300;
  private resizing: boolean = false;
  private aspect(): number { return this.draft.purpose==='cover'?COVER_ASPECT:1; }
  private maxFrame(): number { return Math.max(40,Math.min(this.widthValue-(this.draft.purpose==='cover'?24:40),(this.heightValue-44)*this.aspect())); }
  aboutToAppear(): void {
    const frame=this.maxFrame()*(this.draft.purpose==='cover'?.98:.94);
    this.geometry=new CropGeometry(this.draft.width,this.draft.height,frame,frame/this.aspect());this.sync();
    const sequence=++this.sequence;
    previewImage(this.draft).then((pixel: image.PixelMap) => {
      if(sequence!==this.sequence){pixel.release();return;}this.bitmap=pixel;
    }).catch(() => {if(sequence===this.sequence){this.loadError='图片读取失败，请重新选择';}});
  }
  aboutToDisappear(): void { ++this.sequence;const pixel=this.bitmap;this.bitmap=null;pixel?.release(); }
  private sync(): void {
    this.frameWidth=this.geometry.frameWidth;this.frameHeight=this.geometry.frameHeight;
    this.drawWidth=this.geometry.width*this.geometry.scale;this.drawHeight=this.geometry.height*this.geometry.scale;
    this.shiftX=this.geometry.x;this.shiftY=this.geometry.y;
  }
  private layout(width: number,height: number): void {
    const old=this.maxFrame();this.widthValue=width;this.heightValue=height;
    const next=this.maxFrame();this.geometry.resize(this.geometry.frameWidth*next/old,this.geometry.frameHeight*next/old);this.sync();
  }
  private reset(): void { this.geometry.zoom=1;this.geometry.x=0;this.geometry.y=0;this.sync(); }
  @Builder
  cropImage(shift: boolean = false) {
    if(this.bitmap){Image(this.bitmap).objectFit(ImageFit.Fill).width(this.drawWidth).height(this.drawHeight).draggable(false).translate({x:shift?this.shiftX:0,y:shift?this.shiftY:0})}
  }
  @Builder
  stage() {
    Stack({alignContent:Alignment.Center}) {
      if(this.bitmap){
        Stack(){this.cropImage()}.width(this.drawWidth).height(this.drawHeight).translate({x:this.shiftX,y:this.shiftY}).opacity(0.36).hitTestBehavior(HitTestMode.None)
        Stack({alignContent:Alignment.Center}){this.cropImage(true)}.width(this.frameWidth).height(this.frameHeight)
          .clip(true).borderRadius(this.draft.purpose==='avatar'?this.frameWidth/2:0)
          .border({width:1.3,color:Color.White}).hitTestBehavior(HitTestMode.None)
      }
      if(!this.bitmap&&!this.loadError){LoadingProgress().width(32).height(32).color(Color.White)}
      if(this.loadError){Text(this.loadError).fontSize(14).fontColor(Color.White).padding(20)}
      Stack(){Circle().width(15).height(15).fill(Color.White)}.width(44).height(44)
        .position({x:this.widthValue/2+this.frameWidth/2*(this.draft.purpose==='avatar'?Math.SQRT1_2:1)-22,y:this.heightValue/2+this.frameHeight/2*(this.draft.purpose==='avatar'?Math.SQRT1_2:1)-22})
        .accessibilityText('调整取景框大小').enabled(!this.busy)
        .gesture(PanGesture().onActionStart(()=>{this.resizing=true;this.resizeWidth=this.frameWidth;})
          .onActionUpdate((event: GestureEvent)=>{const factor=this.draft.purpose==='avatar'?Math.SQRT1_2:1;const delta=(event.offsetX+event.offsetY*this.aspect())/factor;
            const width=Math.max(Math.min(112,this.maxFrame()),Math.min(this.maxFrame(),this.resizeWidth+delta));this.geometry.resize(width,width/this.aspect());this.sync();})
          .onActionEnd(()=>{this.resizing=false;}).onActionCancel(()=>{this.resizing=false;}))
    }.width('100%').layoutWeight(1).clip(true).backgroundColor('#080809')
      .onAreaChange((_old: Area,area: Area)=>{const width=Number(area.width),height=Number(area.height);if(width>0&&height>0&&(width!==this.widthValue||height!==this.heightValue)){this.layout(width,height);}})
      .gesture(GestureGroup(GestureMode.Parallel,
        PanGesture({fingers:1}).onActionStart(()=>{this.previousPanX=0;this.previousPanY=0;})
          .onActionUpdate((event: GestureEvent)=>{if(this.busy||this.resizing)return;this.geometry.pan(event.offsetX-this.previousPanX,event.offsetY-this.previousPanY);this.previousPanX=event.offsetX;this.previousPanY=event.offsetY;this.sync();}),
        PinchGesture().onActionStart(()=>{this.pinchZoom=this.geometry.zoom;})
          .onActionUpdate((event: GestureEvent)=>{if(this.busy||this.resizing)return;this.geometry.zoomAt(this.pinchZoom*event.scale,event.pinchCenterX-this.widthValue/2,event.pinchCenterY-this.heightValue/2);this.sync();}),
        TapGesture({count:2}).onAction(()=>{if(!this.busy){this.reset();}})
      ))
  }
  build() {
    Column() {
      Row(){Text(this.draft.purpose==='avatar'?'调整头像':'调整背景图').fontSize(17).fontColor(Color.White).layoutWeight(1);Button('重置').fontSize(13).fontColor('#CCCCCC').backgroundColor(Color.Transparent).height(44).enabled(!this.busy).onClick(()=>{this.reset();})}.width('100%').padding({left:22,right:15,top:10,bottom:8})
      this.stage()
      Text('拖动图片 · 双指缩放 · 白点调整取景框').fontSize(11).fontColor('#A6A3AA').margin({top:14,bottom:10})
      if(this.error){Text(this.error).fontSize(13).fontColor('#FFB0BE').width('100%').padding({left:22,right:22})}
      Row(){
        Button('取消').fontSize(15).width(100).height(44).border({width:1,color:'#88848B'}).backgroundColor('#171519').fontColor(Color.White).onClick(()=>{this.onCancel();})
        Blank()
        Button(this.busy?'保存中…':'确定').fontSize(15).width(100).height(44).backgroundColor('#8A70BD').fontColor(Color.White).enabled(!!this.bitmap&&!this.busy)
          .onClick(()=>{this.onConfirm(this.geometry.zoom,this.geometry.normalizedX(),this.geometry.normalizedY());})
      }.width('100%').padding({left:22,right:22,top:14,bottom:28})
    }.width('100%').height('100%').backgroundColor('#080809')
  }
}
