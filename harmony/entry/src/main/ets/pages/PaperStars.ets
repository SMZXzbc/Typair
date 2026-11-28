import { AnimatorResult } from '@kit.ArkUI';
import { vibrator } from '@kit.SensorServiceKit';
import { SamePageStore } from '../model/SamePageStore';
import { PaperBurst, PaperRect, PaperStar, paperStars, paperStarOpacity } from '../model/PaperStars';

// Each interaction owns its animation. Simultaneous sends must not replace
// the other person's stars or reuse an already fading Image node.
@Component
struct PaperStarBurst {
  @Prop burst: PaperBurst;
  @Prop @Watch('availability') allowed: boolean = false;
  @Prop reduced: boolean = false;
  @Prop haptics: boolean = false;
  @Prop @Watch('geometryChanged') peer: PaperRect = {x:0,y:0,width:0,height:0};
  @Prop @Watch('geometryChanged') own: PaperRect = {x:0,y:0,width:0,height:0};
  @Prop @Watch('geometryChanged') scene: PaperRect = {x:0,y:0,width:0,height:0};
  @State private visible: boolean = false;
  @State private flight: number = 0;
  @State private particles: PaperStar[] = [];
  @State private originX: number = 0;
  @State private originY: number = 0;
  private startTimer: number = -1;
  private endTimer: number = -1;
  private animator: AnimatorResult | null = null;
  private started: boolean = false;
  private finished: boolean = false;
  aboutToAppear(): void { this.schedule(); }
  aboutToDisappear(): void { this.cancel(); }
  private cancel(): void {
    this.finished=true; clearTimeout(this.startTimer); clearTimeout(this.endTimer);
    this.animator?.cancel(); this.animator=null; this.visible=false;
  }
  private availability(): void { if(!this.allowed){this.cancel();}else{this.schedule();} }
  private geometryChanged(): void { this.schedule(); }
  private schedule(): void {
    if(this.started || this.finished){return;}
    clearTimeout(this.startTimer); this.startTimer=setTimeout(()=>{this.start();},16);
  }
  private start(): void {
    if(this.started || this.finished || !this.allowed){return;}
    if(Date.now()-this.burst.bornAt>650){this.cancel();return;}
    const target=this.burst.own?this.peer:this.own;
    // A newly mounted chat can receive SSE before its first layout pass.
    if(target.width<30 || target.height<30 || this.scene.width<30){this.schedule();return;}
    this.started=true; this.originX=target.x-this.scene.x; this.originY=target.y-this.scene.y;
    this.particles=paperStars(this.burst.point,target.width,target.height,this.burst.serial);
    this.flight=0; this.visible=true;
    if(!this.burst.own && this.haptics){
      try{vibrator.startVibration({type:'time',duration:12},{id:0,usage:'touch'}).catch(()=>{});}catch(_){}
    }
    if(!this.reduced){
      // onFrame supplies actual progress; implicit animation only evaluates
      // opacity expressions at 0 and 1, skipping their bright middle phase.
      this.animator=this.getUIContext().createAnimator({duration:1650,easing:'linear',delay:0,fill:'forwards',direction:'normal',iterations:1,begin:0,end:1});
      this.animator.onFrame=(progress:number)=>{if(!this.finished){this.flight=progress;}};
      this.animator.play();
    }
    this.endTimer=setTimeout(()=>{this.cancel();},this.reduced?850:1750);
  }
  build() {
    Stack({alignContent:Alignment.TopStart}) {
      if(this.visible) {
        if(this.reduced) {
          Image($r('app.media.paper_star_soft')).width(22).height(22).opacity(.8)
            .position({x:this.originX+this.particles[0].x-11,y:this.originY+this.particles[0].y-11})
        } else {
          ForEach(this.particles,(star:PaperStar)=>{
            Image(star.gold?$r('app.media.paper_star_gold'):$r('app.media.paper_star_soft')).width(star.size).height(star.size)
              .position({x:this.originX+star.x-star.size/2,y:this.originY+star.y-star.size/2})
              .translate({x:star.dx*this.flight,y:star.dy*this.flight}).rotate({angle:star.rotation*this.flight})
              .scale({x:this.flight<.18?.25+this.flight*4:1-.45*this.flight,y:this.flight<.18?.25+this.flight*4:1-.45*this.flight})
              .opacity(paperStarOpacity(this.flight))
          },(star:PaperStar)=>`${this.burst.serial}:${star.id}`)
        }
      }
    }.width('100%').height('100%').hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
  }
}

@Component
export struct PaperStars {
  @ObjectLink interactions: SamePageStore;
  @Prop serial: number = 0;
  @Prop allowed: boolean = false;
  @Prop reduced: boolean = false;
  @Prop conversationId: string = '';
  @Prop peer: PaperRect = {x:0,y:0,width:0,height:0};
  @Prop own: PaperRect = {x:0,y:0,width:0,height:0};
  @Prop scene: PaperRect = {x:0,y:0,width:0,height:0};
  build() {
    Stack({alignContent:Alignment.TopStart}) {
      ForEach(this.interactions.knockBursts,(burst:PaperBurst)=>{
        if(burst.room===this.conversationId){
          PaperStarBurst({burst,allowed:this.allowed,reduced:this.reduced,haptics:this.interactions.preferences.knockHaptics,peer:this.peer,own:this.own,scene:this.scene})
        }
      },(burst:PaperBurst)=>burst.serial.toString())
    }.width('100%').height('100%').hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
  }
}
