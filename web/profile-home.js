import { calendarHTML } from './chat-calendar.js';
export function profileBody(ui, profile, preview = false) {
  const own=profile.user.id===ui.state.me.id;
  const calendar=calendarHTML(profile.chatCalendar,ui.calendarRange);
  const visitor=preview||own||profile.isFriend?'':'<div class="profile-visitor-actions"><p class="profile-visitor-note">成为好友后，就可以开启专属聊天。</p></div>';
  return '<div class="profile-body">'+calendar+visitor+'</div>';
}
