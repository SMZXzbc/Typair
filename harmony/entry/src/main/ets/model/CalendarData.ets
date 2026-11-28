export interface ChatCalendarDay { date: string; count: number; }
export interface ChatCalendar { scope: string; today: string; startDate: string; timezone: string; days: ChatCalendarDay[]; }
export interface CalendarCell { date: string; count: number; level: number; disabled: boolean; today: boolean; }
export interface CalendarWeek { key: string; month: string; days: CalendarCell[]; }
export const CALENDAR_COLORS: string[] = ['#F0EFF6','#E4DCF9','#C6B5EF','#A18ADE','#765CC5'];
const DAY: number = 86400000;
export function calendarLevel(count: number): number { return count === 0 ? 0 : count < 10 ? 1 : count < 30 ? 2 : count < 80 ? 3 : 4; }
export function calendarGrid(data: ChatCalendar, range: string = 'quarter'): CalendarWeek[] {
  const today = Date.parse(data.today + 'T00:00:00Z'), weekStart = today - new Date(today).getUTCDay() * DAY;
  const oldest = Date.parse(data.startDate + 'T00:00:00Z');
  const start = range === 'year' ? oldest - new Date(oldest).getUTCDay() * DAY : weekStart - 12 * 7 * DAY;
  const end = weekStart + 6 * DAY, weeks: CalendarWeek[] = [], counts: Map<string, number> = new Map();
  data.days.forEach((day: ChatCalendarDay) => { counts.set(day.date, day.count); });
  for (let time = start; time <= end; time += 7 * DAY) {
    const days: CalendarCell[] = [];
    for (let index = 0; index < 7; index++) {
      const date = new Date(time + index * DAY).toISOString().slice(0,10), disabled = time + index * DAY > today || date < data.startDate, count = disabled ? 0 : counts.get(date) || 0;
      days.push({ date: date, count: count, level: calendarLevel(count), disabled: disabled, today: date === data.today });
    }
    const first = days.find((day: CalendarCell) => day.date.slice(8) === '01');
    weeks.push({ key: days[0].date, month: first ? Number(first.date.slice(5,7)) + '月' : weeks.length === 0 ? Number(days[0].date.slice(5,7)) + '月' : '', days: days });
  }
  return weeks;
}
export const EMPTY_CALENDAR: ChatCalendar = { scope: 'unavailable', today: '2026-01-01', startDate: '2025-01-02', timezone: 'Asia/Shanghai', days: [] };
