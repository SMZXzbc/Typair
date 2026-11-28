// Geometry is independent of view state; choosing a landing never resizes a pane.
export const flightDuration = id => /goodnight|sleep/.test(id) ? 900 : /received|ok/.test(id) ? 520 : 680;
export function safeLanding(frame, stage, obstacles = []) {
  const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
  const fit = r => ({...r,x:clamp(r.x,stage.x+4,stage.x+Math.max(4,stage.width-r.width-4)),y:clamp(r.y,stage.y+4,stage.y+Math.max(4,stage.height-r.height-4))});
  const hits = r => obstacles.some(o=>r.x<o.x+o.width+6&&r.x+r.width>o.x-6&&r.y<o.y+o.height+6&&r.y+r.height>o.y-6);
  const first=fit(frame);if(!hits(first))return first;
  const candidates=[];
  for(const o of obstacles) candidates.push(fit({...frame,y:o.y+o.height+8}),fit({...frame,x:o.x+o.width+8}),fit({...frame,x:o.x-frame.width-8}),fit({...frame,y:o.y-frame.height-8}));
  const free=candidates.filter(r=>!hits(r)).sort((a,b)=>Math.hypot(a.x-first.x,a.y-first.y)-Math.hypot(b.x-first.x,b.y-first.y));
  if(free.length)return free[0];
  // A full page leaves a reserved corner next to the writing, with a smaller body.
  const small={...frame,width:44,height:44};
  const corners=[{...small,x:stage.x+stage.width-48,y:stage.y+4},{...small,x:stage.x+4,y:stage.y+stage.height-48}].map(fit);
  return corners.find(r=>!hits(r))||{...small,x:stage.x+stage.width-46,y:stage.y-36};
}
export function pathsMeet(a,b) {
  if(a.sender===b.sender||a.sticker!==b.sticker||a.reduced||b.reduced||!a.points?.length||!b.points?.length)return false;
  const start=Math.max(a.start,b.start),end=Math.min(a.start+a.duration,b.start+b.duration);
  if(end<=start)return false;
  const at=(f,time)=>{const v=Math.max(0,Math.min(f.points.length-1,(time-f.start)/f.duration*(f.points.length-1))),i=Math.floor(v),p=f.points[i],q=f.points[Math.min(i+1,f.points.length-1)];return{x:p.x+(q.x-p.x)*(v-i),y:p.y+(q.y-p.y)*(v-i)};};
  for(let t=start;t<=end;t+=16){const p=at(a,t),q=at(b,t);if(Math.hypot(p.x-q.x,p.y-q.y)<48)return true;}return false;
}
