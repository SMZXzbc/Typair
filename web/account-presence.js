export const presenceMode = user => ['online','invisible','dnd'].includes(user?.presenceMode) ? user.presenceMode : 'online';
export const presenceLabel = (user, connected = true) => !connected ? '连接中…' : ({ online:'在线', invisible:'隐身', dnd:'勿扰' })[presenceMode(user)];
export function presenceSettings(user) {
  const mode=presenceMode(user);
  return `<div class="account-presence-settings"><div class="account-presence-choices" role="group" aria-label="我的状态">${[['online','在线'],['invisible','隐身'],['dnd','勿扰']].map(([value,label])=>`<button type="button" id="settings-presence-${value}" data-action="presence-mode" data-mode="${value}" aria-pressed="${mode===value}">${label}</button>`).join('')}</div><p class="small-note">${({online:'对允许查看状态的朋友显示在线',invisible:'对朋友隐藏在线状态，仍可正常聊天',dnd:'对朋友显示勿扰，暂停消息提醒'})[mode]}</p></div>`;
}
