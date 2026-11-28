import {StickerPlacement,StickerTrailPoint} from './Models';
import {StickerRect} from './StickerDragState';
import {sampleTrail} from './StickerFlight';
@Observed
export class StickerMoment {
  key:string='';stickerId:string='';sourceId:string='';sender:string='';fromOwn:boolean=true;side:string='peer';point:StickerPlacement|null=null;created:number=0;count:number=1;status:string='';caught:boolean=false;returning:boolean=false;busy:boolean=false;collision:number=0;path:StickerTrailPoint[]=[];started:number=0;duration:number=680;acknowledged:string[]=[];retryAction:string='';retryPoint:StickerPlacement|null=null;keys:Map<string,string>=new Map();
}
export function flightDuration(id:string):number {return /goodnight|sleep/.test(id)?900:/received|ok/.test(id)?520:680;}
const clamp=(v:number,low:number,high:number):number=>Math.max(low,Math.min(high,v));
export function safeLanding(frame:StickerRect,stage:StickerRect,obstacles:StickerRect[]):StickerRect {
  const fit=(r:StickerRect):StickerRect=>({x:clamp(r.x,stage.x+4,stage.x+Math.max(4,stage.width-r.width-4)),y:clamp(r.y,stage.y+4,stage.y+Math.max(4,stage.height-r.height-4)),width:r.width,height:r.height});
  const hits=(r:StickerRect):boolean=>obstacles.some((o:StickerRect)=>r.x<o.x+o.width+6&&r.x+r.width>o.x-6&&r.y<o.y+o.height+6&&r.y+r.height>o.y-6);
  const first=fit(frame);if(!hits(first)){return first;}const candidates:StickerRect[]=[];
  obstacles.forEach((o:StickerRect)=>{candidates.push(fit({x:frame.x,y:o.y+o.height+8,width:frame.width,height:frame.height}),fit({x:o.x+o.width+8,y:frame.y,width:frame.width,height:frame.height}),fit({x:o.x-frame.width-8,y:frame.y,width:frame.width,height:frame.height}),fit({x:frame.x,y:o.y-frame.height-8,width:frame.width,height:frame.height}));});
  const free=candidates.filter((r:StickerRect)=>!hits(r)).sort((a:StickerRect,b:StickerRect)=>Math.hypot(a.x-first.x,a.y-first.y)-Math.hypot(b.x-first.x,b.y-first.y));
  if(free.length){return free[0];}return {x:stage.x+stage.width-46,y:stage.y-36,width:44,height:44};
}
export function momentsTouch(a:StickerMoment,b:StickerMoment,time:number):boolean {
  if(a.sender===b.sender||a.stickerId!==b.stickerId||a.path.length<2||b.path.length<2||a.collision||b.collision||time<a.started||time<b.started||time>a.started+a.duration||time>b.started+b.duration){return false;}
  const p=sampleTrail(a.path,(time-a.started)/a.duration),q=sampleTrail(b.path,(time-b.started)/b.duration);return Math.hypot(p.x-q.x,p.y-q.y)<48;
}
