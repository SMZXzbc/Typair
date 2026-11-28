import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { holdFirstResponse } from './qa-harness.mjs';
import { chatNavigate } from './chat-navigation-qa.mjs';

// Browser reference previews only. All accounts and SMS proofs belong to this
// process's disposable database; no cloud service or stored user session is used.
const runId='run-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid;
const output=resolve('artifacts/store-readiness/20261029/browser',runId);
await mkdir(output,{recursive:true});
const password='Isolated-store-ui-2026',proofs=new Map(),secrets=new Set([password]);
const results=[],errors=[],geometry=[],contexts=[],screenshots=[];
let app,unconfigured,browser,origin,currentStep='initialization';
const scrub=value=>{let result=String(value);for(const secret of secrets)result=result.split(secret).join('[REDACTED]');return result;};
async function report(status,extra={}){await writeFile(resolve(output,'report.json'),JSON.stringify({status,runId,isolatedDatabase:true,provider:'in-process mock only; no external SMS sent',screenshotScope:'Local browser reference previews; these are not HarmonyOS native phone store screenshots.',currentStep,results,errors:errors.map(scrub),geometry,screenshots,...extra},null,2));}
async function check(name,fn){currentStep=name;await report('running');const started=Date.now();await fn();results.push({name,passed:true,durationMs:Date.now()-started});await report('running');console.log('PASS '+name);}
async function client(base=origin,size={width:390,height:844}){
  const context=await browser.newContext({viewport:size,locale:'zh-CN',isMobile:true,hasTouch:true,reducedMotion:'reduce'});contexts.push(context);
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());
  await page.goto(base);await page.locator('#legal-accept').waitFor();return page;
}
async function shot(page,name){const path=resolve(output,name+'.png');await page.screenshot({path,fullPage:true});screenshots.push(path);}
async function accept(page){await page.locator('[name="legal-age"][value="adult"]').check();await page.locator('#legal-privacy').check();await page.locator('#legal-terms').check();await page.locator('#legal-accept').click();await page.locator('#auth-form').waitFor();}
async function register(page,username,nickname){await page.locator('[data-action="auth-mode"][data-mode="register"]').click();await page.getByLabel('账号',{exact:true}).fill(username);await page.getByLabel('昵称',{exact:true}).fill(nickname);await page.getByLabel('密码',{exact:true}).fill(password);await page.getByLabel('确认密码',{exact:true}).fill(password);await page.locator('#auth-submit').click();await page.locator('.safety-gate').waitFor();}
const token=page=>page.evaluate(()=>sessionStorage.getItem('chat-ing:single:token'));
async function api(path,accountToken,body,status=200,base=origin){const response=await fetch(base+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(accountToken?{Authorization:'Bearer '+accountToken}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.equal(response.status,status,`${path}: ${JSON.stringify(value.error??{})}`);return value.data??value.error;}
async function identity(page,phone){
  secrets.add(phone);const form=page.locator('form[data-safety-form="identity"]');await form.waitFor();
  await form.locator('[name="phone"]').fill(phone);await form.locator('[name="consent"]').check();
  await form.locator('[data-safety="send-code"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-safety-form="identity"] [name="phone"]')?.readOnly===true);
  const proof=proofs.get(phone);assert.ok(proof,'Mock provider must have received one code');
  // Never serialize, screenshot, trace or log the OTP. It exists only in process memory and the test form.
  await form.locator('[name="code"]').fill(proof);await form.locator('[type="submit"]').click();await page.locator('#chat-search').waitFor();
  proofs.delete(phone);assert.equal(await page.locator('.safety-gate').count(),0);
}
async function overflow(page,label){
  const value=await page.evaluate(()=>({documentWidth:document.documentElement.scrollWidth,viewport:innerWidth,panels:[...document.querySelectorAll('.safety-sheet,.safety-gate,.legal-sheet')].map(node=>({width:node.clientWidth,scrollWidth:node.scrollWidth}))}));
  geometry.push({label,...value});assert.ok(value.documentWidth<=value.viewport+1,label+': horizontal document overflow');for(const panel of value.panels)assert.ok(panel.scrollWidth<=panel.width+1,label+': horizontal panel overflow');
  const footer=page.locator('.safety-gate button,.legal-sheet button').last();
  if(await footer.count()){
    await footer.scrollIntoViewIfNeeded();
    const detail=await footer.evaluate(node=>{const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {reachable:r.width>0&&r.height>0&&(node===hit||node.contains(hit)),rect:{x:r.x,y:r.y,width:r.width,height:r.height},hit:hit?.tagName,hitClass:hit?.className,parents:[...function*(value){for(let parent=value.parentElement;parent;parent=parent.parentElement)yield parent;}(node)].map(parent=>({tag:parent.tagName,id:parent.id,class:parent.className,height:parent.clientHeight,scrollHeight:parent.scrollHeight,scrollTop:parent.scrollTop,overflow:getComputedStyle(parent).overflowY}))};});
    geometry.push({label:label+'-bottom',...detail});assert.equal(detail.reachable,true,label+': bottom action must remain reachable on a short screen');
    await footer.evaluate(node=>{for(let parent=node.parentElement;parent;parent=parent.parentElement)parent.scrollTop=0;});
  }
}
async function ready(page){await page.locator('#chat-search').waitFor();await page.waitForFunction(()=>document.querySelector('[data-connection-label][data-connected="true"]'));}
async function closeSafety(page){const button=page.locator('.safety-overlay [data-safety="close"]');if(await button.count())await button.click();else if(await page.locator('.safety-overlay').count()){await page.locator('.safety-overlay header [data-safety="home"]').click();await page.locator('.safety-overlay [data-safety="close"]').click();}}
async function safetyHome(page){
  if(await page.locator('.safety-overlay').count()){const back=page.locator('.safety-overlay header [data-safety="home"]');if(await back.count())await back.click();return;}
  if(await page.locator('.safety-gate').count()){await page.locator('.safety-gate [data-safety="home"]').click();return;}
  if(await page.locator('#draft-input').count())await chatNavigate(page,'back-home');
  await page.locator('[data-tab="settings"]').click();await page.locator('[data-action="settings-section"][data-section="security"]').click();await page.locator('.settings-page [data-safety="home"]').click();
}
try{
  await report('running');
  app=await createApp({dbPath:':memory:',env:{},enforceCompliance:true,enforceIdentity:true,identityVerification:{pepper:'isolated-browser-test-only-pepper-32-long',sender:{async send(phone,code){proofs.set(phone,code);secrets.add(code);}}}});
  const address=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${address.port}`;
  const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});
  const a=await client(),requests=[];a.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/'))requests.push(new URL(request.url()).pathname);});
  await check('first privacy, refusal and minor declaration never connect account APIs',async()=>{
    assert.equal(await a.locator('#legal-privacy').isChecked(),false);assert.equal(await a.locator('#legal-terms').isChecked(),false);assert.equal(await a.locator('#legal-accept').isDisabled(),true);
    await shot(a,'01-first-privacy-reference');await a.locator('#legal-decline').click();await a.locator('#legal-state').filter({hasText:'已拒绝'}).waitFor();
    await a.locator('[name="legal-age"][value="child"]').check();await a.locator('#legal-privacy').check();await a.locator('#legal-terms').check();assert.equal(await a.locator('#legal-accept').isDisabled(),true);
    assert.deepEqual(requests,[]);for(const size of[{width:320,height:640},{width:360,height:740},{width:430,height:932}]){await a.setViewportSize(size);await overflow(a,'privacy-'+size.width);}await a.setViewportSize({width:390,height:844});
  });
  await check('unverified registration and fresh login stay at the identity gate',async()=>{
    await accept(a);await register(a,'safety_browser_alpha','青禾');let ta=await token(a);secrets.add(ta);
    assert.equal((await api('/account/identity',ta)).verified,false);assert.deepEqual((await api('/bootstrap',ta)).conversations,[]);assert.equal((await api('/events?clientId=unverified',ta,undefined,403)).code,'IDENTITY_REQUIRED');
    for(const size of[{width:320,height:640},{width:360,height:740},{width:430,height:932}]){await a.setViewportSize(size);await overflow(a,'identity-gate-'+size.width);}await a.setViewportSize({width:390,height:844});await shot(a,'02-unverified-gate-reference');
    await a.locator('.safety-gate [data-safety="logout"]').click();await a.locator('#auth-form').waitFor();await a.getByLabel('账号',{exact:true}).fill('safety_browser_alpha');await a.getByLabel('密码',{exact:true}).fill(password);await a.locator('#auth-submit').click();await a.locator('.safety-gate').waitFor();
    ta=await token(a);secrets.add(ta);assert.equal(await a.locator('#chat-search').count(),0);
  });
  await check('UI SMS proof opens communications only after successful verification',async()=>{await identity(a,'13800138000');await ready(a);await shot(a,'03-verified-messages-reference');});
  const b=await client();await accept(b);await register(b,'safety_browser_bravo','云帆');await identity(b,'13900139000');await ready(b);
  const ta=await token(a),tb=await token(b);secrets.add(ta);secrets.add(tb);const ua=await api('/me',ta),ub=await api('/me',tb);let conversation,message;
  await check('two verified browser accounts exchange live drafts and formal messages',async()=>{
    const request=await api('/friends/requests',ta,{userId:ub.id});await api(`/friends/requests/${request.id}/accept`,tb,{});conversation=await api('/conversations/friend',ta,{userId:ub.id});
    for(const page of[a,b]){await page.reload();await ready(page);await page.locator(`[data-action="open-conversation"][data-id="${conversation.id}"]`).click();await page.locator('#draft-input').waitFor();}
    await a.waitForFunction(()=>document.querySelector('#presence')?.classList.contains('together'));await a.locator('#draft-input').fill('同一页里的独立测试消息。');await b.waitForFunction(()=>document.querySelector('#peer-text')?.textContent.includes('独立测试消息'));
    await a.locator('#send-button').click();await b.waitForFunction(()=>document.querySelector('#peer-text')?.textContent.includes('独立测试消息'));
    const history=await api(`/conversations/${conversation.id}/messages`,tb);assert.equal(history.messages.length,1);message=history.messages[0];await shot(b,'04-two-account-chat-reference');
  });
  await check('message report requires explicit evidence consent and displays operator feedback',async()=>{
    await b.locator('[data-action="show-history"]').click();const record=b.locator(`[data-message-id="${message.id}"]`);await record.waitFor();await record.focus();await b.keyboard.press('Shift+F10');await b.locator('[data-safety="report-user"][data-message-id]').click();
    const form=b.locator('[data-safety-form="report"]');await form.waitFor();await form.locator('[name="category"]').selectOption('harassment');await form.locator('[name="description"]').fill('隔离验收：请求核查这条正式消息。');
    assert.equal(await form.locator('[name="evidenceConsent"]').isChecked(),false);await form.locator('[type="submit"]').click();await form.locator('[data-safety-error]').filter({hasText:'主动授权'}).waitFor();assert.equal((await api('/safety/reports',tb)).reports.length,0);
    await form.locator('[name="evidenceConsent"]').check();await form.locator('[type="submit"]').click();await b.getByRole('heading',{name:'我的举报与反馈'}).waitFor();const report=(await api('/safety/reports',tb)).reports[0];assert.ok(report);
    app.safety.resolve('report',report.id,'resolved','隔离验收反馈：已核查并记录','browser-test-operator');await b.locator('.safety-overlay [data-safety="refresh"]').click();await b.getByText('隔离验收反馈：已核查并记录',{exact:true}).waitFor();
    for(const size of[{width:320,height:640},{width:360,height:740},{width:430,height:932}]){await b.setViewportSize(size);await overflow(b,'report-feedback-'+size.width);}await b.setViewportSize({width:390,height:844});await shot(b,'05-report-feedback-reference');
  });
  await check('UI block and unblock control both directions without removing previous formal history',async()=>{
    await closeSafety(b);const existing=b.locator('#chat-modal-root [data-safety="report-user"]');if(await existing.count())await existing.click();else{await b.locator(`[data-message-id="${message.id}"]`).focus();await b.keyboard.press('Shift+F10');await b.locator('[data-safety="report-user"][data-message-id]').click();}
    await b.locator('.safety-overlay [data-safety="block"][data-blocked="true"]').click();await b.waitForFunction(()=>!!document.querySelector('.safety-overlay')||!!document.querySelector('#chat-search'));assert.equal((await api('/safety/blocks',tb)).blocks[0].user.id,ua.id);
    for(const [account,id]of[[ta,'blocked-a'],[tb,'blocked-b']])assert.equal((await api(`/conversations/${conversation.id}/messages`,account,{text:'必须被拦截',clientMessageId:id},403)).code,'COMMUNICATION_BLOCKED');
    assert.equal((await api(`/conversations/${conversation.id}/messages`,tb)).messages[0].id,message.id);
    await b.reload();await ready(b);await safetyHome(b);await b.locator('.safety-overlay [data-safety="blocks"]').click();await b.locator('.safety-overlay [data-safety="block"][data-blocked="false"]').click();
    await b.waitForTimeout(300);assert.deepEqual((await api('/safety/blocks',tb)).blocks,[]);
    await api(`/conversations/${conversation.id}/messages`,ta,{text:'解除后可继续交流',clientMessageId:'unblocked-test'},201);
  });
  await check('late bootstrap cannot refill chats after restriction; appeal remains usable',async()=>{
    await a.reload();await ready(a);const hold=await holdFirstResponse(a,'**/api/bootstrap');
    try{
      await api(`/conversations/${conversation.id}/messages`,tb,{text:'触发一次待处理快照',clientMessageId:'before-restriction'},201);await hold.held();
      app.safety.setAccount(ua.id,'restricted','隔离验收：限制期间可申诉','browser-test-operator');await a.locator('.safety-gate').waitFor();await hold.release();await a.waitForTimeout(150);
      assert.equal(await a.locator('#chat-search').count(),0);assert.equal(await a.locator('.safety-gate').isVisible(),true);assert.deepEqual((await api('/bootstrap',ta)).conversations,[]);
      await a.locator('.safety-gate [data-safety="home"]').click();await a.locator('.safety-overlay [data-safety="appeals"]').click();await a.locator('[data-safety-form="appeal"] [name="description"]').fill('隔离验收：请复核本次限制。');await a.locator('[data-safety-form="appeal"] [type="submit"]').click();
      const appeal=(await api('/safety/appeals',ta)).appeals[0];assert.ok(appeal);app.safety.resolve('appeal',appeal.id,'resolved','复核完成，可以恢复使用','browser-test-operator');await a.locator('.safety-overlay [data-safety="refresh"]').click();await a.getByText('复核完成，可以恢复使用',{exact:true}).waitFor();await shot(a,'06-restriction-appeal-reference');
    }finally{await hold.dispose();}
    app.safety.setAccount(ua.id,'active','隔离验收恢复','browser-test-operator');await closeSafety(a);await a.locator('.safety-gate [data-safety="recheck"]').click();await ready(a);
  });
  await check('missing SMS configuration truthfully disables verification and all communications',async()=>{
    unconfigured=await createApp({dbPath:':memory:',env:{},enforceCompliance:true,enforceIdentity:true});const addr=await unconfigured.listen(0,'127.0.0.1'),base=`http://127.0.0.1:${addr.port}`;
    const page=await client(base,{width:320,height:640});await accept(page);await register(page,'no_sms_browser','未开通核验');await page.getByText('身份核验通道尚未开通，当前无法发送验证码或开始聊天。可联系支持或管理账号。',{exact:true}).waitFor();assert.equal(await page.locator('[data-safety="send-code"]').count(),0);
    const t=await token(page);secrets.add(t);assert.equal((await api('/account/identity',t,undefined,200,base)).configured,false);assert.equal((await api('/events?clientId=absent-provider',t,undefined,403,base)).code,'IDENTITY_REQUIRED');
    await overflow(page,'unconfigured-320');await shot(page,'07-unconfigured-gate-reference');
  });
  assert.deepEqual(errors,[]);await report('passed',{passed:results.length,failed:0});console.log(JSON.stringify({passed:results.length,failed:0,output,screenshotScope:'browser references, not native screenshots'}));
}catch(error){await report('failed',{passed:results.length,failed:1,error:scrub(error.stack??error)});console.error(scrub(error.message));console.error('Browser safety verification failed at '+currentStep+'; report: '+output);process.exitCode=1;}
finally{for(const context of contexts)await context.close().catch(()=>{});await browser?.close();await app?.close();await unconfigured?.close();}
