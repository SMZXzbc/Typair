export const WRITING_FONTS=['hand','clear','book'],WRITING_INKS=['purple','blue','gray'];
export function writingStyle(value={}){return {font:WRITING_FONTS.includes(value?.font)?value.font:'hand',ink:WRITING_INKS.includes(value?.ink)?value.ink:'purple'};}
export function writingInk(ink){return {purple:'#7563AE',blue:'#577C97',gray:'#625C69'}[ink]||'#7563AE';}
export function writingFamily(font){return {hand:'TypairHand',book:'TypairBook',clear:'sans-serif'}[font]||'TypairHand';}
export function writingUnits(text){const result=[];let joined=false,regional=0;for(const char of text){const code=char.codePointAt(0),extend=code>=0x300&&code<=0x36f||code>=0x1ab0&&code<=0x1aff||code>=0x1dc0&&code<=0x1dff||code>=0xfe00&&code<=0xfe0f||code>=0xfe20&&code<=0xfe2f||code>=0x1f3fb&&code<=0x1f3ff||code>=0xe0100&&code<=0xe01ef||code===0x20e3||code>=0xe0020&&code<=0xe007f,isRegional=code>=0x1f1e6&&code<=0x1f1ff;if(result.length&&(joined||extend||code===0x200d||isRegional&&regional%2===1||char==='\n'&&result.at(-1)==='\r'))result[result.length-1]+=char;else result.push(char);joined=code===0x200d;regional=isRegional?regional+1:0;}return result;}
export function writingChange(before,after){const a=writingUnits(before),b=writingUnits(after);let start=0,end=0;while(start<a.length&&start<b.length&&a[start]===b[start])start++;while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end])end++;return {prefix:b.slice(0,start).join(''),changed:b.slice(start,b.length-end).join(''),suffix:end?b.slice(-end).join(''):''};}
// Keep one request in flight and collapse waiting updates to the latest draft.
export class DraftPump{
 constructor(send,interval=80){this.send=send;this.interval=interval;this.timer=null;this.running=false;this.dirty=false;this.generation=0;}
 request(immediate=false){this.dirty=true;if(this.running||this.timer!==null)return;const generation=this.generation;this.timer=setTimeout(()=>{this.timer=null;this.flush(generation);},immediate?0:this.interval);}
 async flush(generation){if(generation!==this.generation||!this.dirty)return;this.dirty=false;this.running=true;try{await this.send();}catch{}finally{if(generation===this.generation){this.running=false;if(this.dirty)this.request();}}}
 reset(){this.generation++;clearTimeout(this.timer);this.timer=null;this.running=false;this.dirty=false;}
}
