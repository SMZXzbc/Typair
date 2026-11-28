import {writingChange,writingStyle,writingFamily,writingInk} from './writing-core.js';
import {renderMarkedWriting} from './marked-writing.js';
export class LiveWriting {
 constructor(motion){this.motion=motion;this.node=null;this.text='';this.draft=false;this.fonts=new Map();}
 font(font){const family=writingFamily(font);if(font!=='clear'&&!this.fonts.has(font)){this.fonts.set(font,document.fonts.load(`23px ${family}`).catch(()=>[]));}return family;}
 render(node,text,draft,active,marks=[],selection){
  if(this.node!==node){this.node=node;this.text='';this.draft=false;this.markKey='';}
  if(draft)renderMarkedWriting(this,node,text,active,marks,selection);
  this.text=text;this.draft=draft;
 }
 apply(surface,prefs,peer){const own=writingStyle({font:prefs.writerFont,ink:prefs.writerInk}),other=writingStyle(peer),reader=prefs.readerFont||'original';surface.style.setProperty('--writing-own-font',this.font(reader==='original'?own.font:reader));surface.style.setProperty('--writing-peer-font',this.font(reader==='original'?other.font:reader));surface.style.setProperty('--writing-own-ink',writingInk(own.ink));surface.style.setProperty('--writing-peer-ink',writingInk(other.ink));}
 reset(){cancelAnimationFrame(this.frame);this.node=null;this.text='';this.draft=false;}
}
