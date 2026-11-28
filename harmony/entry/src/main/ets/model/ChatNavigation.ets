export interface ChatSwipe { dx: number; dy: number; startX: number; width: number; duration: number; fingers: number; blocked: boolean; }
export function chatSwipeAction(view: string, direction: string): string {
  if(view === 'live') {return direction === 'left'?'history':direction === 'right'?'leave':'';}
  return view === 'history' && direction === 'right'?'live':'';
}
export function swipeDirection(event: ChatSwipe): string {
  if(event.blocked || event.fingers !== 1 || event.startX < 24 || event.startX > event.width-24 || event.duration > 600 || Math.abs(event.dx) < 72 || Math.abs(event.dy) > 38 || Math.abs(event.dx) < Math.abs(event.dy)*1.7) { return ''; }
  return event.dx < 0 ? 'left' : 'right';
}
export function homeSwipeTarget(direction: string, tab: string, row: boolean = false, rowOpen: boolean = false): string {
  if (!direction || rowOpen) { return ''; }
  if (tab === '消息') { return direction === 'right' ? 'profile' : direction === 'left' && !row ? '联系人' : ''; }
  return tab === '联系人' && direction === 'right' ? '消息' : '';
}
