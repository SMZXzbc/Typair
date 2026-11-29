
export function seedChatSession(page, token) {
  return page.addInitScript(({token})=>{
    sessionStorage.setItem('chat-ing:single:token',token);
  },{token});
}

async function clickBack(page) {
  if(await page.locator('#chat-modal-root').count())await page.locator('[data-chat="close-chat-modal"]').click();
  await page.locator('.chat-back').click();
}

export async function chatNavigate(page, action) {
  if(await page.locator('#history-surface').count()) {
    if(action==='show-history')return;
    if(['back-live','back-search','back-home'].includes(action)){
      await clickBack(page);
      await page.locator('#history-surface').waitFor({state:'detached'});
      if(action!=='back-home'||await page.locator('#chat-search').count())return;
    }
  }
  if(action==='back-home'&&await page.locator('#live-surface').count()) {
    await clickBack(page);
    await page.locator('#live-surface').waitFor({state:'detached'});
    return;
  }
  await page.locator(`[data-action="${action}"]`).first().click();
}
