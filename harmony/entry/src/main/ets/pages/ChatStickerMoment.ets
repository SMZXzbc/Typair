import {AnimatorResult} from '@kit.ArkUI';
import {StickerMoment} from '../model/StickerPlay';
import {StickerTrailPoint} from '../model/Models';
import {StickerRect} from '../model/StickerDragState';
import {resampleTrail,sampleTrail} from '../model/StickerFlight';
import {stickerFile,stickerLabel} from '../model/ChatCatalog';
import {ChatStore} from '../model/ChatStore';
@Component
export struct ChatStickerMoment {
  @ObjectLink vm:ChatStore;
  @ObjectLink moment:StickerMoment;
  @Prop @Watch('bump') collision:number=0;
  @Prop @Watch('busyChanged') busy:boolean=false;
  @Prop @Watch('retryChanged') retryAction:string='';
  @Prop @Watch('caughtChanged') caught:boolean=false;
  @Prop @Watch('geometryChanged') scene:StickerRect={x:0,y:0,width:360,height:600};
  @Prop @Watch('geometryChanged') destination:StickerRect={x:0,y:0,width:156,height:174};
  @Prop origin:StickerRect={x:0,y:0,width:360,height:300};
  onReturn:(key:string,event:GestureEvent)=>void=()=>{};
  onHaptic:()=>void=()=>{};
  @State x:number=0;@State y:number=0;@State alpha:number=0;@State sx:number=1;@State sy:number=1;@State rotation:number=0;@State blurValue:number=0;@State landed:boolean=false;@State spark:number=0;
  private animator:AnimatorResult|null=null;
  private timers:number[]=[];
  private geometry:string='';
  private generation:number=0;
  private context:CanvasRenderingContext2D=new CanvasRenderingContext2D(new RenderingContextSettings(true));
  aboutToAppear():void{this.timers.push(setTimeout(()=>{this.start();},16));}
  aboutToDisappear():void{this.cancel();}
  private cancel():void{++this.generation;this.animator?.cancel();this.animator=null;this.timers.forEach((timer:number)=>{clearTimeout(timer);});this.timers=[];this.moment.path=[];this.context.clearRect(0,0,this.scene.width,this.scene.height);}
  private geometryKey():string{return `${this.scene.width},${this.scene.height},${this.destination.x},${this.destination.y},${this.destination.width},${this.destination.height}`;}
  private geometryChanged():void{if(this.geometry&&this.geometryKey()!==this.geometry){this.cancel();this.alpha=0;this.landed=false;}}
  private imageSize():number{return this.destination.width<100?44:112;}
  private interactive():boolean{return this.landed&&this.alpha>0.3&&!this.moment.fromOwn&&!this.moment.returning&&this.moment.side==='own'&&!!this.moment.sourceId;}
  private start():void{
    this.geometry=this.geometryKey();const generation=this.generation,size=this.imageSize(),end:StickerTrailPoint={x:this.destination.x-this.scene.x+this.destination.width/2,y:this.destination.y-this.scene.y+this.destination.height/2},jelly=this.moment.stickerId.startsWith('jelly-'),reduced=!this.vm.motionAllowed(),duration=reduced?140:jelly?this.moment.duration:650;
    let points:StickerTrailPoint[]=(this.moment.point?.trail||[]).map((p:StickerTrailPoint):StickerTrailPoint=>({x:p.x*this.scene.width,y:(this.moment.fromOwn?p.y:1-p.y)*this.scene.height}));
    if(points.length<2){const start:StickerTrailPoint={x:this.origin.x-this.scene.x+this.origin.width*.3,y:this.origin.y-this.scene.y+this.origin.height*.65};points=[];for(let i=0;i<32;i++){const t=i/31;points.push({x:start.x+(end.x-start.x)*t+Math.sin(Math.PI*t)*45,y:start.y+(end.y-start.y)*t});}}
    points=resampleTrail(points.concat([end]),64);this.moment.path=jelly&&!reduced?points:[];this.moment.started=Date.now();this.moment.duration=duration;
    this.x=(jelly&&!reduced?points[0].x:end.x)-size/2;this.y=(jelly&&!reduced?points[0].y:end.y)-size/2;this.alpha=jelly&&!reduced?1:0;this.blurValue=!jelly&&!reduced?6:0;
    if(jelly&&!reduced){this.animator=this.getUIContext().createAnimator({duration:duration+260,easing:'linear',delay:0,fill:'forwards',direction:'normal',iterations:1,begin:0,end:1});
      this.animator.onFrame=(progress:number)=>{if(generation!==this.generation){return;}const t=Math.min(1,progress*(duration+260)/duration),p=sampleTrail(points,t),q=sampleTrail(points,Math.min(1,t+.02));this.x=p.x-size/2;this.y=p.y-size/2;if(t<1&&!this.moment.collision){this.sx=.88+.12*t;this.sy=1.12-.12*t;}this.rotation=Math.max(-12,Math.min(12,(q.x-p.x)*.25));this.context.clearRect(0,0,this.scene.width,this.scene.height);const last=Math.floor(t*(points.length-1)),first=Math.max(1,last-14),fade=Math.max(0,1-Math.max(0,progress*(duration+260)-duration)/260);this.context.lineCap='round';for(let i=first;i<=last;i++){this.context.beginPath();this.context.moveTo(points[i-1].x,points[i-1].y);this.context.lineTo(points[i].x,points[i].y);this.context.lineWidth=2.4;this.context.strokeStyle=`rgba(156,135,219,${fade*.23*(i-first+1)/14})`;this.context.stroke();}this.vm.touchMoment(this.moment.key);};this.animator.play();
    }else{this.getUIContext().animateTo({duration,curve:Curve.EaseInOut},()=>{this.alpha=1;this.blurValue=0;});}
    this.timers.push(setTimeout(()=>{if(generation!==this.generation){return;}this.landed=true;this.rotation=0;if(jelly&&!reduced){this.bump();}if(this.interactive()){this.vm.interactSticker(this.moment.key,'arrive').catch(()=>{});}},duration));
    this.timers.push(setTimeout(()=>{if(generation===this.generation){this.landed=false;this.getUIContext().animateTo({duration:350,curve:Curve.EaseInOut},()=>{this.alpha=0;});}},reduced?950:duration+1050));
  }
  private busyChanged():void{if(!this.landed&&!this.busy){return;}this.timers.forEach((timer:number)=>{clearTimeout(timer);});this.timers=[];if(this.busy){this.alpha=1;this.landed=true;this.timers.push(setTimeout(()=>{this.alpha=0;this.landed=false;},6000));}else if(!this.retryAction){this.timers.push(setTimeout(()=>{this.getUIContext().animateTo({duration:350,curve:Curve.EaseOut},()=>{this.alpha=0;this.landed=false;});},1000));}}
  private retryChanged():void{if(!this.retryAction){return;}this.timers.forEach((timer:number)=>{clearTimeout(timer);});this.timers=[];this.alpha=1;this.landed=true;this.blurValue=0;this.timers.push(setTimeout(()=>{this.alpha=0;this.landed=false;},4500));}
  private caughtChanged():void{if(this.caught){this.bump();}}
  private bump():void{if(!this.vm.motionAllowed()){return;}this.sx=1.1;this.sy=.88;this.spark=this.collision?1:0;this.getUIContext().animateTo({duration:230,curve:Curve.EaseOut},()=>{this.sx=1;this.sy=1;this.spark=0;});}
  build(){
    Stack({alignContent:Alignment.TopStart}){
      Canvas(this.context).width(this.scene.width).height(this.scene.height).position({x:-this.x,y:-this.y}).hitTestBehavior(HitTestMode.None)
      Image($rawfile(`stickers/${stickerFile(this.moment.stickerId)}`)).width(this.imageSize()).height(this.imageSize()).objectFit(ImageFit.Contain).draggable(false)
        .position({x:0,y:0}).scale({x:this.sx,y:this.sy}).rotate({angle:this.rotation}).opacity(this.alpha).blur(this.blurValue)
        .hitTestBehavior(this.interactive()?HitTestMode.Default:HitTestMode.None).focusable(this.interactive())
        .accessibilityText(`接住${stickerLabel(this.moment.stickerId)}，长按可以回送`)
        .onClick(()=>{if(this.interactive()&&!this.moment.caught&&!this.moment.busy){this.onHaptic();this.vm.interactSticker(this.moment.key,this.moment.retryAction||'catch',this.moment.retryPoint).catch(()=>{});}})
        .gesture(LongPressGesture({duration:380}).onAction((event:GestureEvent)=>{if(this.interactive()){this.onReturn(this.moment.key,event);}}))
      if(this.destination.width>=100){Text(this.moment.status+(this.moment.count>1?` ×${this.moment.count}`:'')).fontSize(10).fontColor('#9382A9').position({x:this.destination.x-this.scene.x-this.x-12,y:this.destination.y-this.scene.y-this.y+3}).width(this.destination.width+24).textAlign(TextAlign.Center).opacity(this.landed?this.alpha:0).hitTestBehavior(HitTestMode.None)}
      if(this.spark>0){Text('♡').fontSize(24).fontColor('#A78AC5').opacity(this.spark).position({x:this.imageSize()/2,y:-12}).hitTestBehavior(HitTestMode.None)}
    }.width(this.imageSize()).height(this.imageSize()).position({x:this.x,y:this.y}).clip(false).hitTestBehavior(this.interactive()?HitTestMode.Default:HitTestMode.None)
  }
}

@Component
export struct ChatStickerPickup {
  @Prop stickerId:string='';
  @Prop reduced:boolean=false;
  @State sx:number=1.1;
  @State sy:number=.88;
  aboutToAppear():void{if(this.reduced){this.sx=1;this.sy=1;return;}this.getUIContext().animateTo({duration:210,curve:Curve.EaseOut},()=>{this.sx=1;this.sy=1;});}
  build(){Image($rawfile(`stickers/${stickerFile(this.stickerId)}`)).width(96).height(96).objectFit(ImageFit.Contain).scale({x:this.sx,y:this.sy})}
}
