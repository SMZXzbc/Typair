import {writingChange,writingUnits} from './WritingCore';
export interface TextMark {start:number;end:number;kind:string;color?:string;}
export interface TextSelection {start:number;end:number;direction:string;focused:boolean;}
export interface MarkSnapshot {text:string;marks:TextMark[];}
export interface MarkRect {x:number;y:number;width:number;height:number;}
export function layoutRects(layout:LayoutManager,start:number,end:number,offsetX:number=0,offsetY:number=0):MarkRect[] {
  try{return layout.getRectsForRange({start,end},0,0).map((box:TextBox):MarkRect=>({x:px2vp(box.rect.left+offsetX),y:px2vp(box.rect.top+offsetY),width:px2vp(box.rect.right-box.rect.left),height:px2vp(box.rect.bottom-box.rect.top)}));}catch(_){return [];}
}
export function copyMark(mark:TextMark,start:number=mark.start,end:number=mark.end):TextMark{return {start,end,kind:mark.kind,color:mark.color};}
export function markColor(color:string='yellow'):string {return color==='purple'?'#CBB4EB':color==='green'?'#ACCEAE':'#F0D978';}
export function textBoundaries(text:string):number[] {let offset=0;const result:number[]=[0];writingUnits(text).forEach((unit:string)=>{offset+=unit.length;result.push(offset);});return result;}
export function normalizeMarks(text:string,marks:TextMark[]=[]):TextMark[] {
  const boundaries=textBoundaries(text),valid:TextMark[]=marks.filter((m:TextMark)=>['highlight','underline','circle','strike'].includes(m.kind)&&Number.isInteger(m.start)&&Number.isInteger(m.end)&&m.start>=0&&m.end>m.start&&m.end<=text.length&&boundaries.includes(m.start)&&boundaries.includes(m.end)).map((m:TextMark):TextMark=>({start:m.start,end:m.end,kind:m.kind,color:m.kind==='highlight'?['yellow','purple','green'].includes(m.color||'')?m.color:'yellow':undefined}));
  valid.sort((a:TextMark,b:TextMark)=>a.kind.localeCompare(b.kind)||(a.color||'').localeCompare(b.color||'')||a.start-b.start||a.end-b.end);
  const result:TextMark[]=[];valid.forEach((m:TextMark)=>{const last=result[result.length-1];if(last&&last.kind===m.kind&&last.color===m.color&&m.start<=last.end){last.end=Math.max(last.end,m.end);}else{result.push(copyMark(m));}});
  return result.sort((a:TextMark,b:TextMark)=>a.start-b.start||a.end-b.end||a.kind.localeCompare(b.kind)).slice(0,128);
}
export function textSelection(text:string,raw:TextSelection|null=null):TextSelection {
  const points=textBoundaries(text),a=Math.max(0,Math.min(text.length,raw?raw.start:text.length)),b=Math.max(0,Math.min(text.length,raw?raw.end:text.length));let start=0,end=0;
  points.forEach((point:number)=>{if(point<=a){start=point;}if(point<=b){end=point;}});
  return {start:Math.min(start,end),end:Math.max(start,end),direction:raw?.direction==='backward'?'backward':'forward',focused:raw?.focused!==false};
}
export function rebaseMarks(before:string,after:string,marks:TextMark[]):TextMark[] {
  if(before===after){return normalizeMarks(after,marks);}const change=writingChange(before,after),from=change.prefix.length,to=before.length-change.suffix.length,added=change.changed.length,delta=after.length-before.length,result:TextMark[]=[];
  normalizeMarks(before,marks).forEach((m:TextMark)=>{if(m.end<=from){result.push(m);}else if(m.start>=to){result.push(copyMark(m,m.start+delta,m.end+delta));}else if(m.start<=from&&m.end>=to){result.push(copyMark(m,m.start,m.end+delta));}else{if(m.start<from){result.push(copyMark(m,m.start,from));}if(m.end>to){result.push(copyMark(m,from+added,m.end+delta));}}});
  return normalizeMarks(after,result);
}
export function toggleMark(text:string,marks:TextMark[],start:number,end:number,kind:string,color:string='yellow'):TextMark[] {
  const range=textSelection(text,{start,end,direction:'forward',focused:true}),current=normalizeMarks(text,marks);if(range.start===range.end){return current;}
  const covered=current.some((m:TextMark)=>(kind==='clear'||m.kind===kind)&&m.start<=range.start&&m.end>=range.end&&(kind!=='highlight'||m.color===color));const result:TextMark[]=[];
  current.forEach((m:TextMark)=>{if(kind!=='clear'&&m.kind!==kind||m.end<=range.start||m.start>=range.end){result.push(m);return;}if(m.start<range.start){result.push(copyMark(m,m.start,range.start));}if(m.end>range.end){result.push(copyMark(m,range.end,m.end));}});
  if(kind!=='clear'&&!covered&&['highlight','underline','circle','strike'].includes(kind)){result.push({start:range.start,end:range.end,kind,color:kind==='highlight'?color:undefined});}
  return normalizeMarks(text,result);
}
