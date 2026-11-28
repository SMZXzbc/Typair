const DAY = 86400000;
export const CALENDAR_COLORS = ['#F0EFF6','#E4DCF9','#C6B5EF','#A18ADE','#765CC5'];
const stamp = day => Date.parse(day+'T00:00:00Z');
const key = time => new Date(time).toISOString().slice(0,10);
export function calendarLevel(count) { return count === 0 ? 0 : count < 10 ? 1 : count < 30 ? 2 : count < 80 ? 3 : 4; }
export function calendarGrid(data, range = 'quarter') {
  const today=stamp(data.today), weekStart=today-new Date(today).getUTCDay()*DAY;
  const start=range==='year'?stamp(data.startDate)-new Date(stamp(data.startDate)).getUTCDay()*DAY:weekStart-12*7*DAY;
  const end=weekStart+6*DAY, counts=new Map(data.days.map(day=>[day.date,day.count])), weeks=[];
  for(let time=start;time<=end;time+=7*DAY){
    const days=Array.from({length:7},(_,index)=>{const date=key(time+index*DAY),disabled=time+index*DAY>today||date<data.startDate,count=disabled?0:counts.get(date)||0;return {date,count,level:calendarLevel(count),disabled,today:date===data.today};});
    const first=days.find(day=>day.date.slice(8)==='01');
    weeks.push({key:days[0].date,month:first?Number(first.date.slice(5,7))+'月':weeks.length===0?Number(days[0].date.slice(5,7))+'月':'',days});
  }
  return weeks;
}
export function calendarStats(weeks) {
  const days=weeks.flatMap(week=>week.days).filter(day=>!day.disabled);
  return {total:days.reduce((sum,day)=>sum+day.count,0),activeDays:days.filter(day=>day.count>0).length};
}
export function calendarHTML(data, range = 'quarter') {
  if(!data)return '<section class="chat-calendar calendar-pending"><h3>聊天足迹</h3><p>正在读取聊天日历…</p></section>';
  if(data.scope==='unavailable')return '<section class="chat-calendar calendar-private"><span class="calendar-eyebrow">CHAT DAYS</span><h3>把相遇，慢慢聊成日常</h3><p>成为好友后，这里会记录你们一起聊天的日子。</p></section>';
  const weeks=calendarGrid(data,range),stats=calendarStats(weeks);
  const title=data.scope==='self'?'聊天足迹':'我们的聊天',verb=data.scope==='self'?'发送':'共同聊了';
  return `<section class="chat-calendar" aria-label="${title}" data-range="${range}" data-today="${data.today}">
    <header class="calendar-heading"><div><span class="calendar-eyebrow">CHAT DAYS</span><h3>${title}<i aria-hidden="true">✦</i></h3></div><div class="calendar-ranges" role="group" aria-label="日历范围">${[['quarter','近三个月'],['year','全年']].map(([value,label])=>`<button type="button" data-social-action="calendar-range" data-range="${value}" aria-pressed="${range===value}">${label}</button>`).join('')}</div></header>
    <div class="calendar-summary"><div><strong>${stats.total.toLocaleString('zh-CN')}</strong><span>条消息</span></div><p>聊过 <b>${stats.activeDays}</b> 天</p></div>
    <div class="calendar-chart">
      <div class="calendar-weekdays" aria-hidden="true"><span>一</span><span>三</span><span>五</span></div>
      <div class="calendar-scroll" tabindex="0" aria-label="${range==='year'?'左右滑动查看全年日历':'聊天日历'}">
        <div class="calendar-weeks" style="--weeks:${weeks.length}">${weeks.map(week=>`<div class="calendar-week"><span class="calendar-month" aria-hidden="true">${week.month}</span>${week.days.map(day=>{
          const dateLabel=`${Number(day.date.slice(5,7))}月${Number(day.date.slice(8))}日${day.today?' · 今天':''}`;
          const countLabel=`${verb} ${day.count.toLocaleString('zh-CN')} 条消息`;
          return `<button type="button" class="calendar-day${day.disabled?' is-future':''}${day.today?' is-today':''}" tabindex="${day.today?0:-1}" data-social-action="calendar-day" data-date="${day.date}" data-level="${day.level}" style="--day-color:${CALENDAR_COLORS[day.level]}" ${day.disabled?'disabled':''} aria-pressed="false" aria-label="${dateLabel}，${countLabel}"></button>`;
        }).join('')}</div>`).join('')}</div>
      </div>
      <span class="calendar-day-detail" aria-hidden="true" hidden></span>
    </div>
  </section>`;
}

export function closeCalendarDetail(root = document) {
  const day = root.querySelector('.calendar-day.is-selected');
  if (!day) return false;
  day.classList.remove('is-selected');
  day.setAttribute('aria-pressed', 'false');
  day.closest('.calendar-chart').querySelector('.calendar-day-detail').hidden = true;
  return true;
}

export function focusCalendarDay(day, preventScroll = false) {
  const previous = day.closest('.calendar-scroll').querySelector('.calendar-day[tabindex="0"]');
  if (previous) previous.tabIndex = -1;
  day.tabIndex = 0;
  day.focus({preventScroll});
}

export function toggleCalendarDetail(day) {
  const chart = day.closest('.calendar-chart');
  const wasOpen = day.classList.contains('is-selected');
  closeCalendarDetail(chart);
  focusCalendarDay(day, true);
  if (wasOpen) return;

  const detail = chart.querySelector('.calendar-day-detail');
  detail.textContent = day.getAttribute('aria-label').replace('，', '　');
  detail.hidden = false;
  const bounds = chart.getBoundingClientRect();
  const cell = day.getBoundingClientRect();
  const center = cell.left + cell.width / 2 - bounds.left;
  const halfWidth = detail.offsetWidth / 2;
  const left = Math.max(halfWidth, Math.min(center, bounds.width - halfWidth));
  detail.style.left = `${left}px`;
  detail.style.top = `${cell.top - bounds.top - 8}px`;
  detail.style.setProperty('--detail-arrow', `${halfWidth + center - left}px`);
  day.classList.add('is-selected');
  day.setAttribute('aria-pressed', 'true');
}
