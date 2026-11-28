import { StickerTrailPoint } from './Models';
export function resampleTrail(points: StickerTrailPoint[], count: number = 48): StickerTrailPoint[] {
  if(points.length<2) {return points.slice();}
  const lengths: number[]=[0];for(let i=1;i<points.length;i++) {lengths.push(lengths[i-1]+Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y));}
  const total=lengths[lengths.length-1];if(total<0.0001) {return [points[0],points[points.length-1]];}
  const out: StickerTrailPoint[]=[];let edge=1;
  for(let i=0;i<count;i++) {const distance=total*i/(count-1);while(edge<lengths.length-1&&lengths[edge]<distance) {edge++;}const t=(distance-lengths[edge-1])/(lengths[edge]-lengths[edge-1]||1),a=points[edge-1],b=points[edge];out.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});}
  return out;
}
export function sampleTrail(points: StickerTrailPoint[], progress: number): StickerTrailPoint {
  const scaled=Math.max(0,Math.min(1,progress))*(points.length-1),i=Math.min(points.length-2,Math.floor(scaled)),t=scaled-i,a=points[Math.max(0,i-1)],b=points[i],c=points[i+1],d=points[Math.min(points.length-1,i+2)];
  return {x:0.5*((2*b.x)+(-a.x+c.x)*t+(2*a.x-5*b.x+4*c.x-d.x)*t*t+(-a.x+3*b.x-3*c.x+d.x)*t*t*t),y:0.5*((2*b.y)+(-a.y+c.y)*t+(2*a.y-5*b.y+4*c.y-d.y)*t*t+(-a.y+3*b.y-3*c.y+d.y)*t*t*t)};
}
