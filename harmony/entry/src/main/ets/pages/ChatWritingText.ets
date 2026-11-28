import {TextMark,TextSelection,MarkRect,layoutRects} from '../model/TextMarks';
import {ChatTextDecorations} from './ChatTextDecorations';
import {historyTextRuns,HistoryTextRun} from '../model/HistoryPaper';
import {writingChange,writingFamily} from '../model/WritingCore';

// Only changed text receives ink animation. The enclosing scroll area owns size.
@Component
export struct ChatWritingText {
  @Prop marks:TextMark[]=[];
  @Prop selection:TextSelection|null=null;
  @Prop query:string='';
  @Prop alignText:TextAlign=TextAlign.Start;
  @Prop lineHeightValue:number=0;
  @State canvasHeight:number=42;
  @State canvasWidth:number=0;
  private textController:TextController=new TextController();
  private rectangles(start:number,end:number):MarkRect[]{return layoutRects(this.textController.getLayoutManager(),start,end);}
  @Prop @Watch('changed') text: string = '';
  @Prop fresh: boolean = false;
  @Prop @Watch('activityChanged') active: boolean = false;
  @Prop font: string = 'hand';
  @Prop @Watch('inkChanged') ink: string = '#7563AE';
  @Prop reduced: boolean = false;
  @Prop fontSizeValue: number = 23;
  @State prefix: string = '';
  @State addition: string = '';
  @State suffix: string = '';
  @State additionInk: string = '#7563AE';
  @State cursorInk: string = '#807A8B';
  private previous: string = '';
  private timer: number = -1;
  private generation: number = 0;
  aboutToAppear(): void {this.previous=this.text;this.prefix=this.text;this.activityChanged();}
  private inkChanged(): void {++this.generation;clearTimeout(this.timer);this.additionInk=this.ink;this.activityChanged();}
  private activityChanged(): void {this.cursorInk=this.active ? '#70'+this.ink.substring(1) : '#807A8B';if(this.active&&!this.reduced) {this.getUIContext().animateTo({duration:750,curve:Curve.EaseInOut},() => {this.cursorInk=this.ink;});}}
  aboutToDisappear(): void {++this.generation;clearTimeout(this.timer);}
  private changed(): void {
    if(this.previous===this.text) {return;}
    ++this.generation;clearTimeout(this.timer);
    const delta=writingChange(this.previous,this.text);this.previous=this.text;
    this.prefix=delta.prefix;this.addition=delta.changed;this.suffix=delta.suffix;
    if(!this.fresh || this.reduced || !delta.changed) {this.additionInk=this.ink;return;}
    this.additionInk='#70'+this.ink.substring(1);
    const generation=this.generation;
    this.timer=setTimeout(() => {if(generation!==this.generation) {return;}this.getUIContext().animateTo({duration:150,curve:Curve.EaseOut},() => {this.additionInk=this.ink;});},16);
  }
  build() {
    Stack({alignContent:Alignment.TopStart}) {
    Text(undefined,{controller:this.textController}) {
      if(this.query){ForEach(historyTextRuns(this.text,this.query),(run:HistoryTextRun)=>{Span(run.text).textBackgroundStyle({color:run.highlight?'#EEE2BA':Color.Transparent,radius:3})})}else{
      Span(this.prefix).fontColor(this.ink)
      Span(this.addition).fontColor(this.fresh ? this.additionInk : this.ink)
      Span(this.suffix).fontColor(this.ink)
      }
    }.width('100%').fontFamily(writingFamily(this.font)).fontSize(this.fontSizeValue).lineHeight(this.lineHeightValue||this.fontSizeValue*1.8).wordBreak(WordBreak.NORMAL).textAlign(this.alignText).copyOption(CopyOptions.InApp)
      .onAreaChange((_old:Area,area:Area)=>{this.canvasHeight=Number(area.height);this.canvasWidth=Number(area.width);})
    ChatTextDecorations({text:this.text,marks:this.marks,selection:this.fresh?this.selection:null,active:this.active,reduced:this.reduced,ink:this.ink,lineHeight:this.lineHeightValue||this.fontSizeValue*1.8,layoutKey:this.font+':'+this.canvasWidth+':'+this.canvasHeight+':'+this.fontSizeValue+':'+this.lineHeightValue,rects:(start:number,end:number)=>this.rectangles(start,end)}).height(this.canvasHeight)
    }.width('100%')
  }
}
