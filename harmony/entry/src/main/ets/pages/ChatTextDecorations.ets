import {TextMark,TextSelection,MarkRect,markColor,textBoundaries} from '../model/TextMarks';

@Component
export struct ChatTextDecorations {
  @Prop @Watch('schedule') text:string='';
  @Prop @Watch('schedule') marks:TextMark[]=[];
  @Prop @Watch('schedule') selection:TextSelection|null=null;
  @Prop @Watch('schedule') layoutKey:string='';
  @Prop @Watch('schedule') active:boolean=false;
  @Prop @Watch('schedule') reduced:boolean=false;
  @Prop ink:string='#7563AE';
  @Prop lineHeight:number=41;
  rects:(start:number,end:number)=>MarkRect[]=()=>[];
  private context:CanvasRenderingContext2D=new CanvasRenderingContext2D(new RenderingContextSettings(true));
  private timer:number=-1;
  private blink:number=-1;
  private ready:boolean=false;
  private bright:boolean=true;
  aboutToDisappear():void {clearTimeout(this.timer);clearTimeout(this.blink);this.ready=false;}
  private schedule():void {clearTimeout(this.timer);clearTimeout(this.blink);this.bright=true;this.timer=setTimeout(()=>{this.paint();},32);}
  private paint():void {
    if(!this.ready){return;}const c=this.context;c.clearRect(0,0,c.width,c.height);c.lineCap='round';c.lineJoin='round';
    this.marks.forEach((m:TextMark)=>{this.rects(m.start,m.end).forEach((r:MarkRect)=>{
      if(r.width<=0||r.y+r.height<0||r.y>c.height){return;}const x=r.x,y=r.y,w=r.width,h=r.height;
      c.beginPath();c.lineWidth=1.3;c.strokeStyle=this.ink;c.globalAlpha=.68;
      if(m.kind==='highlight'){c.fillStyle=markColor(m.color);c.globalAlpha=.4;c.moveTo(x,y+h*.18);c.lineTo(x+w,y+h*.12);c.lineTo(x+w,y+h*.9);c.lineTo(x,y+h*.94);c.closePath();c.fill();}
      else if(m.kind==='underline'){c.moveTo(x,y+h*.96);c.bezierCurveTo(x+w*.3,y+h*.87,x+w*.65,y+h*1.05,x+w,y+h*.93);c.stroke();}
      else if(m.kind==='circle'){c.ellipse(x+w/2,y+h/2,Math.max(3,w/2+1),Math.max(4,h/2+1),-.025,0,Math.PI*2);c.stroke();}
      else if(m.kind==='strike'){c.moveTo(x,y+h*.52);c.lineTo(x+w,y+h*.48);c.stroke();}
    });});c.globalAlpha=1;
    const s=this.selection;if(s?.focused){
      if(s.end>s.start){c.fillStyle='#BBA3DD';c.globalAlpha=.2;this.rects(s.start,s.end).forEach((r:MarkRect)=>{c.fillRect(r.x,r.y,r.width,r.height);});c.globalAlpha=1;}
      const point=s.direction==='backward'?s.start:s.end,bounds=textBoundaries(this.text),next=bounds.find((p:number)=>p>point),prev=bounds.filter((p:number)=>p<point).pop();
      let boxes:MarkRect[]=next!==undefined?this.rects(point,next):prev!==undefined?this.rects(prev,point):[];let x=0,y=3,height=this.lineHeight*.65;
      if(boxes.length){const r=next!==undefined?boxes[0]:boxes[boxes.length-1];x=next!==undefined?r.x:r.x+r.width;y=r.y;height=r.height;if(next===undefined&&this.text.endsWith('\n')){x=0;y+=this.lineHeight;}}
      c.fillStyle=this.ink;c.globalAlpha=(this.active||this.bright||this.reduced)?0.85:0.2;c.fillRect(x,y,1.7,height);c.globalAlpha=1;
      if(!this.active&&!this.reduced){clearTimeout(this.blink);this.blink=setTimeout(()=>{this.bright=!this.bright;this.paint();},600);}
    }
  }
  build(){
    Canvas(this.context).width('100%').height('100%').onReady(()=>{this.ready=true;this.schedule();}).onAreaChange(()=>{this.schedule();}).hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
  }
}
