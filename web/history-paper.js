const DAY=86400000,ZONE=8*3600000;
export function historyDay(value){const stamp=Date.parse(value);return Number.isFinite(stamp)?new Date(stamp+ZONE).toISOString().slice(0,10):'';}
export function historyDayLabel(day){return `${Number(day.slice(0,4))}年${Number(day.slice(5,7))}月${Number(day.slice(8,10))}日`;}
export function historyClock(value){const date=new Date(Date.parse(value)+ZONE);return `${String(date.getUTCHours()).padStart(2,'0')}:${String(date.getUTCMinutes()).padStart(2,'0')}`;}
export function historyDayRange(day){
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
 const stamp=Date.parse(day+'T00:00:00Z');if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==day)return null;
 return {start:new Date(stamp-ZONE).toISOString(),end:new Date(stamp-ZONE+DAY).toISOString()};
}
export function historyRows(messages){return messages.map((message,index)=>{const previous=messages[index-1],day=historyDay(message.createdAt),newDay=!previous||day!==historyDay(previous.createdAt);return {message,day:newDay?day:'',showAuthor:newDay||previous.senderId!==message.senderId||Date.parse(message.createdAt)-Date.parse(previous.createdAt)>300000};});}
export function historyImageSize(media,maxWidth=180,maxHeight=220){const width=media.width>0?media.width:4,height=media.height>0?media.height:3,scale=Math.min(maxWidth/width,maxHeight/height,1);return {width:Math.max(44,Math.round(width*scale)),height:Math.max(44,Math.round(height*scale))};}
