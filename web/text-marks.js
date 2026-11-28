import {writingChange,writingUnits} from './writing-core.js';

export const MARK_KINDS = ['highlight','underline','circle','strike'];
export const MARK_COLORS = {yellow:'#F0D978',purple:'#CBB4EB',green:'#ACCEAE'};
export const MAX_MARKS = 128;
export function textBoundaries(text) {
  let offset=0; return [0,...writingUnits(text).map(unit=>offset+=unit.length)];
}
export function normalizeMarks(text, marks=[]) {
  const boundaries=new Set(textBoundaries(text));
  const valid=(Array.isArray(marks)?marks:[]).filter(mark=>mark&&MARK_KINDS.includes(mark.kind)&&Number.isInteger(mark.start)&&Number.isInteger(mark.end)&&mark.start>=0&&mark.end>mark.start&&mark.end<=text.length&&boundaries.has(mark.start)&&boundaries.has(mark.end))
    .map(mark=>({start:mark.start,end:mark.end,kind:mark.kind,...(mark.kind==='highlight'?{color:Object.hasOwn(MARK_COLORS,mark.color)?mark.color:'yellow'}:{})}));
  valid.sort((a,b)=>a.kind.localeCompare(b.kind)||(a.color||'').localeCompare(b.color||'')||a.start-b.start||a.end-b.end);
  const result=[];
  for(const mark of valid){const last=result.at(-1);if(last&&last.kind===mark.kind&&last.color===mark.color&&mark.start<=last.end)last.end=Math.max(last.end,mark.end);else result.push({...mark});}
  return result.sort((a,b)=>a.start-b.start||a.end-b.end||a.kind.localeCompare(b.kind)).slice(0,MAX_MARKS);
}
export function readMarks(text,value) {
  if(value===undefined)return [];
  const boundaries=new Set(textBoundaries(text));
  if(!Array.isArray(value)||value.length>MAX_MARKS||value.some(mark=>!mark||!MARK_KINDS.includes(mark.kind)||!Number.isSafeInteger(mark.start)||!Number.isSafeInteger(mark.end)||mark.start<0||mark.end<=mark.start||mark.end>text.length||!boundaries.has(mark.start)||!boundaries.has(mark.end)||mark.kind==='highlight'&&mark.color!==undefined&&!Object.hasOwn(MARK_COLORS,mark.color)))throw new Error('文字标记无效');
  return normalizeMarks(text,value);
}
export function textSelection(text,raw) {
  const points=textBoundaries(text), snap=value=>points.reduce((last,point)=>point<=Math.max(0,Math.min(text.length,Number.isFinite(value)?value:text.length))?point:last,0);
  const a=snap(raw?.start),b=snap(raw?.end);
  return {start:Math.min(a,b),end:Math.max(a,b),direction:raw?.direction==='backward'?'backward':'forward',focused:raw?.focused!==false};
}
export function readSelection(text,raw) {
  if(raw===undefined)return textSelection(text);
  if(!raw||!Number.isSafeInteger(raw.start)||!Number.isSafeInteger(raw.end)||raw.start<0||raw.end<raw.start||raw.end>text.length||typeof raw.focused!=='boolean'||raw.direction!==undefined&&!['forward','backward','none'].includes(raw.direction))throw new Error('光标位置无效');
  return textSelection(text,raw);
}
export function rebaseMarks(before,after,marks) {
  if(before===after)return normalizeMarks(after,marks);
  const change=writingChange(before,after),from=change.prefix.length,to=before.length-change.suffix.length,added=change.changed.length,delta=after.length-before.length,result=[];
  for(const mark of normalizeMarks(before,marks)) {
    if(mark.end<=from)result.push(mark);
    else if(mark.start>=to)result.push({...mark,start:mark.start+delta,end:mark.end+delta});
    else if(mark.start<=from&&mark.end>=to)result.push({...mark,end:mark.end+delta});
    else {
      if(mark.start<from)result.push({...mark,end:from});
      if(mark.end>to)result.push({...mark,start:from+added,end:mark.end+delta});
    }
  }
  return normalizeMarks(after,result);
}
export function toggleMark(text,marks,start,end,kind,color='yellow') {
  const range=textSelection(text,{start,end}),current=normalizeMarks(text,marks);
  if(range.start===range.end)return current;
  const matches=mark=>kind==='clear'||mark.kind===kind;
  const covered=current.some(mark=>matches(mark)&&mark.start<=range.start&&mark.end>=range.end&&(kind!=='highlight'||mark.color===color));
  const result=[];
  for(const mark of current){if(!matches(mark)||mark.end<=range.start||mark.start>=range.end){result.push(mark);continue;}if(mark.start<range.start)result.push({...mark,end:range.start});if(mark.end>range.end)result.push({...mark,start:range.end});}
  if(kind!=='clear'&&!covered&&MARK_KINDS.includes(kind))result.push({...range,kind,...(kind==='highlight'?{color}: {})});
  return normalizeMarks(text,result);
}

// Escape every text run; styles are restricted to the fixed palette above.
export function markedHTML(text,marks,escape,query='') {
  const normalized=normalizeMarks(text,marks),hits=[];
  if(query){const pattern=new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu');for(const match of text.matchAll(pattern))hits.push({start:match.index,end:match.index+match[0].length});}
  const points=[...new Set([0,text.length,...normalized.flatMap(mark=>[mark.start,mark.end]),...hits.flatMap(hit=>[hit.start,hit.end])])].sort((a,b)=>a-b);
  return points.slice(0,-1).map((start,i)=>{const end=points[i+1],active=normalized.filter(mark=>mark.start<=start&&mark.end>=end),classes=active.map(mark=>'text-mark-'+mark.kind),highlight=active.find(mark=>mark.kind==='highlight');let html=escape(text.slice(start,end));if(hits.some(hit=>hit.start<=start&&hit.end>=end))html='<mark>'+html+'</mark>';return active.length?`<span class="text-mark ${classes.join(' ')}"${highlight?` style="--mark-color:${MARK_COLORS[highlight.color]}"`:''}>${html}</span>`:html;}).join('');
}
