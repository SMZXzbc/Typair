import {writingChange} from './writing-core.js';
import {markedHTML,normalizeMarks,textSelection} from './text-marks.js';
const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function renderMarkedWriting(writer,node,text,active,marks=[],selection){
 const normalized=normalizeMarks(text,marks),key=JSON.stringify([text,normalized]);
 if(key!==writer.markKey||!writer.draft){
  const delta=writingChange(writer.draft?writer.text:'',text),from=delta.prefix.length,to=from+delta.changed.length;
  const segment=(start,end)=>markedHTML(text.slice(start,end),normalized.filter(m=>m.start<end&&m.end>start).map(m=>({...m,start:Math.max(start,m.start)-start,end:Math.min(end,m.end)-start})),escape);
  node.innerHTML=(normalized.length?markedHTML(text,normalized,escape)+'<span class="writing-addition"></span>':segment(0,from)+'<span class="writing-addition">'+segment(from,to)+'</span>'+segment(to,text.length))+(text.endsWith('\n')?'<br class="writing-end">':'')+'<span class="writing-caret" aria-hidden="true"></span><span class="writing-selection" aria-hidden="true"></span>';
  if(writer.draft&&delta.changed)writer.motion.animate(node.querySelector('.writing-addition'),[{opacity:.4},{opacity:1}],{duration:150});writer.markKey=key;
 }
 const selected=textSelection(text,selection),position=()=>{if(node.isConnected)positionCaret(node,text,selected,active);};position();cancelAnimationFrame(writer.frame);writer.frame=requestAnimationFrame(position);
}
function textRange(node,start,end=start){
 const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),points=[];let item,offset=0;
 while((item=walker.nextNode())){points.push({node:item,start:offset,end:offset+item.length});offset+=item.length;}
 const locate=value=>points.find(p=>value<=p.end)||points.at(-1),a=locate(start),b=locate(end);if(!a||!b)return null;
 const range=document.createRange();range.setStart(a.node,Math.max(0,start-a.start));range.setEnd(b.node,Math.max(0,end-b.start));return range;
}
function positionCaret(node,text,selected,active){
 const caret=node.querySelector('.writing-caret'),selection=node.querySelector('.writing-selection');if(!caret||!selection)return;
 caret.classList.toggle('is-active',active);caret.hidden=!selected.focused;selection.replaceChildren();
 const box=node.getBoundingClientRect(),point=selected.direction==='backward'?selected.start:selected.end;
 let rect=textRange(node,point)?.getClientRects()[0];const lineHeight=parseFloat(getComputedStyle(node).lineHeight)||38;
 if(!rect||!rect.height){const prev=textRange(node,Math.max(0,point-1),point)?.getClientRects(),last=prev?.[prev.length-1];rect=last?{left:text[point-1]==='\n'?box.left:last.right,top:last.top+(text[point-1]==='\n'?lineHeight:0),height:last.height}:{left:box.left,top:box.top+5,height:lineHeight*.65};}
 caret.style.left=(rect.left-box.left)+'px';caret.style.top=(rect.top-box.top)+'px';caret.style.height=rect.height+'px';
 if(selected.focused&&selected.end>selected.start){for(const r of textRange(node,selected.start,selected.end)?.getClientRects()||[]){if(!r.width)continue;const part=document.createElement('i');Object.assign(part.style,{left:(r.left-box.left)+'px',top:(r.top-box.top)+'px',width:r.width+'px',height:r.height+'px'});selection.append(part);}}
}
