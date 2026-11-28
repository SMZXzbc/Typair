export function resampleTrail(points,count=48) {
  if(points.length<2)return points.map(p=>({...p}));
  const lengths=[0];for(let i=1;i<points.length;i++)lengths.push(lengths.at(-1)+Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y));
  const total=lengths.at(-1);if(total<.0001)return [points[0],points.at(-1)];
  const out=[];let edge=1;
  for(let i=0;i<count;i++){const distance=total*i/(count-1);while(edge<lengths.length-1&&lengths[edge]<distance)edge++;const t=(distance-lengths[edge-1])/(lengths[edge]-lengths[edge-1]||1),a=points[edge-1],b=points[edge];out.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});}
  return out;
}
export function sampleTrail(points,progress) {
  const scaled=Math.max(0,Math.min(1,progress))*(points.length-1),i=Math.min(points.length-2,Math.floor(scaled)),t=scaled-i,a=points[Math.max(0,i-1)],b=points[i],c=points[i+1],d=points[Math.min(points.length-1,i+2)];
  const curve=key=>.5*((2*b[key])+(-a[key]+c[key])*t+(2*a[key]-5*b[key]+4*c[key]-d[key])*t*t+(-a[key]+3*b[key]-3*c[key]+d[key])*t*t*t);
  return {x:curve('x'),y:curve('y')};
}
export function paintTrail(context,points,progress=1,alpha=1) {
  const end=Math.floor(progress*(points.length-1));context.lineCap='round';context.lineJoin='round';
  for(let i=Math.max(1,end-14);i<=end;i++){context.beginPath();context.moveTo(points[i-1].x,points[i-1].y);context.lineTo(points[i].x,points[i].y);context.strokeStyle=`rgba(156,135,219,${alpha*.23*(i-Math.max(0,end-14))/14})`;context.lineWidth=2.4;context.stroke();}
}
