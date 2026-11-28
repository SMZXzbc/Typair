import {LEGAL_VERSION} from '../server/legal.mjs';

export function seedChatSession(page, token) {
  return page.addInitScript(({token,version})=>{
    sessionStorage.setItem('chat-ing:single:token',token);
    localStorage.setItem('typair:legal-consent',JSON.stringify({policyVersion:version,termsVersion:version,ageBand:'adult',privacy:true,terms:true,acceptedAt:new Date().toISOString()}));
  },{token,version:LEGAL_VERSION});
}

async function swipeBack(page) {
  if(await page.locator('#chat-modal-root').count())await page.locator('[data-chat="close-chat-modal"]').click();
  const header=await page.locator('.chat-topbar').boundingBox();
  const cdp=await page.context().newCDPSession(page);
  const x=header.x+60,y=header.y+header.height/2;
  try {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+210*i/8,y,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } finally { await cdp.detach(); }
}

export async function chatNavigate(page, action) {
  if(await page.locator('#history-surface').count()) {
    if(action==='show-history')return;
    if(['back-live','back-search','back-home'].includes(action)){
      await swipeBack(page);
      await page.locator('#history-surface').waitFor({state:'detached'});
      if(action!=='back-home'||await page.locator('#chat-search').count())return;
    }
  }
  if(action==='back-home'&&await page.locator('#live-surface').count()) {
    await swipeBack(page);
    await page.locator('#live-surface').waitFor({state:'detached'});
    return;
  }
  await page.locator(`[data-action="${action}"]`).first().click();
}
