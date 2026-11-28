export interface WritingStyle {font: string;ink: string;}
export interface WritingChange {prefix: string;changed: string;suffix: string;}
export function writingStyle(value: WritingStyle | null=null): WritingStyle {return {font:['hand','clear','book'].includes(value?.font || '')?value!.font:'hand',ink:['purple','blue','gray'].includes(value?.ink || '')?value!.ink:'purple'};}
export function writingInk(ink: string): string {return ink==='blue'?'#577C97':ink==='gray'?'#625C69':'#7563AE';}
export function writingFamily(font: string): string {return font==='book'?'TypairBook':font==='clear'?'HarmonyOS Sans':'TypairHand';}
export function writingUnits(text: string): string[] {const result: string[]=[];let joined=false,regional=0;for(const char of text){const code=char.codePointAt(0) || 0,extend=code>=0x300&&code<=0x36f||code>=0x1ab0&&code<=0x1aff||code>=0x1dc0&&code<=0x1dff||code>=0xfe00&&code<=0xfe0f||code>=0xfe20&&code<=0xfe2f||code>=0x1f3fb&&code<=0x1f3ff||code>=0xe0100&&code<=0xe01ef||code===0x20e3||code>=0xe0020&&code<=0xe007f,isRegional=code>=0x1f1e6&&code<=0x1f1ff;if(result.length&&(joined||extend||code===0x200d||isRegional&&regional%2===1||char==='\n'&&result[result.length-1]==='\r')) {result[result.length-1]+=char;} else {result.push(char);}joined=code===0x200d;regional=isRegional?regional+1:0;}return result;}
export function writingChange(before: string,after: string): WritingChange {const a=writingUnits(before),b=writingUnits(after);let start=0,end=0;while(start<a.length&&start<b.length&&a[start]===b[start]) {start++;}while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end]) {end++;}return {prefix:b.slice(0,start).join(''),changed:b.slice(start,b.length-end).join(''),suffix:end?b.slice(-end).join(''):''};}
export class DraftPump {
 private send: () => Promise<void>;
 private interval: number;
 private timer: number=-1;
 private running: boolean=false;
 private dirty: boolean=false;
 private generation: number=0;
 constructor(send: () => Promise<void>,interval: number=80){this.send=send;this.interval=interval;}
 request(immediate: boolean=false): void {this.dirty=true;if(this.running||this.timer>=0) {return;}const generation=this.generation;this.timer=setTimeout(() => {this.timer=-1;this.flush(generation);},immediate?0:this.interval);}
 private async flush(generation: number): Promise<void> {if(generation!==this.generation||!this.dirty) {return;}this.dirty=false;this.running=true;try {await this.send();} catch (_) {} finally {if(generation===this.generation) {this.running=false;if(this.dirty) {this.request();}}}}
 reset(): void {++this.generation;clearTimeout(this.timer);this.timer=-1;this.running=false;this.dirty=false;}
}
