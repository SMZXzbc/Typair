import { Message, ChatMedia } from './Models';
export interface HistoryRow {message: Message;day: string;showAuthor: boolean;}
export interface HistoryImageSize {width: number;height: number;}
export interface HistoryTextRun {text: string;highlight: boolean;}
export function historyDay(value: string): string {const stamp=Date.parse(value);return Number.isFinite(stamp)?new Date(stamp+8*3600000).toISOString().slice(0,10):'';}
export function historyDayLabel(day: string): string {return `${Number(day.slice(0,4))}年${Number(day.slice(5,7))}月${Number(day.slice(8,10))}日`;}
export function historyClock(value: string): string {const date=new Date(Date.parse(value)+8*3600000);return `${date.getUTCHours().toString().padStart(2,'0')}:${date.getUTCMinutes().toString().padStart(2,'0')}`;}
export function historyRows(messages: Message[]): HistoryRow[] {return messages.map((message: Message,index: number): HistoryRow => {const previous=messages[index-1],day=historyDay(message.createdAt),newDay=!previous||day!==historyDay(previous.createdAt);return {message:message,day:newDay?day:'',showAuthor:newDay||previous.senderId!==message.senderId||Date.parse(message.createdAt)-Date.parse(previous.createdAt)>300000};});}
export function historyImageSize(media: ChatMedia,maxWidth: number=180,maxHeight: number=220): HistoryImageSize {const width=media.width>0?media.width:4,height=media.height>0?media.height:3,scale=Math.min(maxWidth/width,maxHeight/height,1);return {width:Math.max(44,Math.round(width*scale)),height:Math.max(44,Math.round(height*scale))};}
export function historyTextRuns(text: string,query: string): HistoryTextRun[] {
 if(!query) {return [{text:text,highlight:false}];}const runs: HistoryTextRun[]=[],lower=text.toLowerCase(),needle=query.toLowerCase();let cursor=0,index=lower.indexOf(needle);
 while(index>=0) {if(index>cursor) {runs.push({text:text.slice(cursor,index),highlight:false});}runs.push({text:text.slice(index,index+query.length),highlight:true});cursor=index+query.length;index=lower.indexOf(needle,cursor);}if(cursor<text.length) {runs.push({text:text.slice(cursor),highlight:false});}return runs;
}
export class HistoryRowData implements IDataSource {
 private items: HistoryRow[]=[];
 private listeners: DataChangeListener[]=[];
 totalCount(): number {return this.items.length;}
 getData(index: number): HistoryRow {return this.items[index];}
 registerDataChangeListener(listener: DataChangeListener): void {if(!this.listeners.includes(listener)) {this.listeners.push(listener);}}
 unregisterDataChangeListener(listener: DataChangeListener): void {this.listeners=this.listeners.filter((saved: DataChangeListener) => saved!==listener);}
 update(messages: Message[]): void {
  const next=historyRows(messages),previous=this.items,start=next.findIndex((row: HistoryRow) => row.message.id===previous[0]?.message.id);
  if(!previous.length||!next.length||start<0||next.length<previous.length||!previous.every((row: HistoryRow,index: number) => next[start+index]?.message.id===row.message.id)) {this.items=next;this.listeners.forEach((listener: DataChangeListener) => {listener.onDataReloaded();});return;}
  this.items=previous.slice();
  for(let index=start-1;index>=0;index--) {this.items.unshift(next[index]);this.listeners.forEach((listener: DataChangeListener) => {listener.onDataAdd(0);});}
  for(let index=start+previous.length;index<next.length;index++) {this.items.push(next[index]);this.listeners.forEach((listener: DataChangeListener) => {listener.onDataAdd(index);});}
  previous.forEach((row: HistoryRow,index: number) => {const replacement=next[start+index];if(row.message!==replacement.message||row.day!==replacement.day||row.showAuthor!==replacement.showAuthor) {this.items[start+index]=replacement;this.listeners.forEach((listener: DataChangeListener) => {listener.onDataChange(start+index);});}});
 }
}
