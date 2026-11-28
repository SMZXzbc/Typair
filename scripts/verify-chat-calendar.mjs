import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server/app.mjs';
import {chinaDay} from '../server/chat-calendar.mjs';
import {browserRuntime} from './browser-runtime.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/profile-calendar/20261017/browser');await mkdir(output,{recursive:true});
const results=[],errors=[];let app,browser,page,origin;
async function api(path,account,body,status=200){const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j.data;}
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
const social=action=>page.locator(`[data-social-action="${action}"]`);
const detail=()=>page.locator('.calendar-day-detail:not([hidden])');
async function openProfile(id){await page.locator(`[data-social-action="profile"][data-id="${id}"]`).first().click();await page.locator('.chat-calendar:not(.calendar-pending)').waitFor();}
async function assertDetailAbove(cell){
 const [bubble,day,chart]=await Promise.all([detail().boundingBox(),cell.boundingBox(),page.locator('.calendar-chart').boundingBox()]);
 assert.ok(bubble&&day&&chart);
 assert.ok(Math.abs(bubble.y+bubble.height-day.y+8)<1);
 assert.ok(bubble.x>=chart.x-1&&bubble.x+bubble.width<=chart.x+chart.width+1);
}
try{
 app=await createApp({dbPath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
 const owner=await api('/auth/register',null,{username:'calendar_owner',nickname:'小曾',password:'password123'},201),peer=await api('/auth/register',null,{username:'calendar_peer',nickname:'大曾',password:'password123'},201);
 const request=await api('/friends/requests',owner,{userId:peer.user.id});await api(`/friends/requests/${request.id}/accept`,peer,{});const room=await api('/conversations/friend',owner,{userId:peer.user.id});
 await api('/social/profile',owner,{bio:'在日常里，收集认真聊天的时刻。',gender:'其他',birthday:'2000-03-12',school:'BUOT',region:'广东',interests:['音乐','散步'],display:{gender:true,age:true,school:true,region:true,interests:true},status:{text:'旧状态不应该出现在主页',availability:'available',expiresAt:null},topics:[{text:'旧话题也不应该出现'}]});
 const today=chinaDay(),base=Date.parse(today+'T00:00:00Z'),insert=app.db.prepare('INSERT INTO messages(id,conversation_id,sender_id,client_message_id,text,created_at) VALUES(?,?,?,?,?,?)');
 app.db.exec('BEGIN');for(let i=0;i<210;i++){const date=new Date(base-i*86400000).toISOString().slice(0,10),count=i===0?56:i%11===0?0:[3,14,48,120,7,28,0][(i*7+Math.floor(i/3))%7];for(let j=0;j<count;j++)insert.run(randomUUID(),room.id,j%4===0?peer.user.id:owner.user.id,randomUUID(),'隔离预览数据，不写入真实聊天',date+'T04:00:00.000Z');}app.db.exec('COMMIT');
 const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'});page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>errors.push(error.message));await page.addInitScript(token=>sessionStorage.setItem('chat-ing:single:token',token),owner.token);await page.goto(origin);
 await page.locator('[name="legal-age"][value="adult"]').check();
 await page.locator('#legal-privacy').check();
 await page.locator('#legal-terms').check();
 await page.locator('#legal-accept').click();
 await page.locator('#chat-search').waitFor();await page.locator('#brand-splash').waitFor({state:'detached'});await openProfile(owner.user.id);
 await check('默认只显示日历与统计，图例和日期详情栏已移除',async()=>{
  const calendar=page.locator('.chat-calendar');
  assert.doesNotMatch(await calendar.innerText(),/每一天，自动记录|仅统计|按北京时间/);
  assert.equal(await calendar.locator('.calendar-legend,.calendar-selected').count(),0);
  assert.equal(await detail().count(),0);
 });
 await check('原有一句话和问题入口被日历替换，封面资料保留',async()=>{assert.equal(await social('set-status').count(),0);assert.equal(await social('topics').count(),0);assert.equal(await page.locator('.profile-questions,.profile-state-line').count(),0);assert.equal(await page.locator('.profile-hero').count(),1);assert.equal(await page.locator('.calendar-week').count(),13);assert.equal(await page.locator('.calendar-day').count(),91);await page.screenshot({path:resolve(output,'01-profile-calendar-390.png'),fullPage:true});});
 await check('五档紫色来自真实统计；点按今日在方格上方显示实际数量',async()=>{
  const data=(await api(`/social/profiles/${owner.user.id}`,owner)).chatCalendar;
  const latest=data.days.find(day=>day.date===today)?.count||0;
  const cell=page.locator('.calendar-day.is-today');
  await cell.click();
  assert.match(await detail().innerText(),new RegExp(`今天\\s+发送 ${latest} 条消息`));
  await assertDetailAbove(cell);
  for(const level of [0,1,2,3,4])assert.ok(await page.locator(`.calendar-day[data-level="${level}"]`).count()>0);
  assert.equal(await page.locator('.calendar-day.is-future:enabled').count(),0);
 });
 await check('气泡跟随点按的方格，同格再点或点外部可关闭',async()=>{
  await page.locator('.profile-hero').evaluate(node=>node.dataset.testIdentity='original');
  const empty=page.locator('.calendar-day[data-level="0"]:enabled').first();
  await empty.click();
  assert.equal(await empty.getAttribute('aria-pressed'),'true');
  assert.match(await detail().innerText(),/发送 0 条消息/);
  await assertDetailAbove(empty);
  await empty.click();
  assert.equal(await detail().count(),0);
  await empty.click();
  await page.locator('.calendar-heading h3').click();
  assert.equal(await detail().count(),0);
  assert.equal(await page.locator('.profile-hero').getAttribute('data-test-identity'),'original');
 });
 await check('方向键移动焦点，回车显示详情，Escape 关闭',async()=>{
  await page.locator('.calendar-day.is-today').focus();
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator('.calendar-day:focus').getAttribute('data-date'),new Date(base-86400000).toISOString().slice(0,10));
  assert.equal(await detail().count(),0);
  await page.keyboard.press('Enter');
  await assertDetailAbove(page.locator('.calendar-day:focus'));
  await page.keyboard.press('Escape');
  assert.equal(await detail().count(),0);
 });
 await check('全年可横向浏览，滚动和切换范围会收起气泡',async()=>{
  await page.locator('[data-range="year"][data-social-action="calendar-range"]').click();
  assert.ok(await page.locator('.calendar-week').count()>=53);
  const scroller=page.locator('.calendar-scroll');
  assert.ok(await scroller.evaluate(node=>node.scrollWidth>node.clientWidth&&node.scrollLeft>0));
  assert.ok(await scroller.locator('.calendar-day').evaluateAll(cells=>cells.every(cell=>{
   const {width,height}=cell.getBoundingClientRect();
   return Math.abs(width-15)<1&&Math.abs(width-height)<1;
  })));
  const cell=page.locator('.calendar-day.is-today');
  await cell.click();
  await assertDetailAbove(cell);
  await page.screenshot({path:resolve(output,'02-profile-calendar-year.png')});
  await scroller.evaluate(node=>{node.scrollLeft=0;});
  await detail().waitFor({state:'detached'});
  await page.locator('[data-range="quarter"][data-social-action="calendar-range"]').click();
  assert.equal(await page.locator('.calendar-week').count(),13);
  assert.equal(await detail().count(),0);
 });
 await check('320至768宽度下格子保持正方形，两侧方格的气泡均不溢出',async()=>{
  for(const width of [320,360,390,430,768]){
   await page.setViewportSize({width,height:844});
   const geometry=await page.locator('.chat-calendar').evaluate(node=>({width:node.clientWidth,scroll:node.scrollWidth,cell:node.querySelector('.calendar-day').getBoundingClientRect().toJSON()}));
   assert.ok(geometry.scroll<=geometry.width+1);
   assert.ok(Math.abs(geometry.cell.width-geometry.cell.height)<1);
   for(const cell of [page.locator('.calendar-day').first(),page.locator('.calendar-day.is-today')]){
    await cell.click();
    await assertDetailAbove(cell);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   }
   await page.screenshot({path:resolve(output,`03-calendar-${width}.png`)});
   await page.locator('.calendar-heading h3').click();
  }
  await page.setViewportSize({width:390,height:844});
 });
 await check('资料编辑和预览保留日历，更多设置不再出现状态和问题',async()=>{await social('edit-profile').click();await page.locator('[data-field="privacy"]').click();assert.equal(await page.locator('[name="visibility_status"],[name="visibility_topics"]').count(),0);await social('profile-overview').click();await social('profile-preview').click();assert.equal(await page.locator('#social-modal-root .chat-calendar').count(),1);await social('profile-overview').click();await social('close-editor').click();});
 await check('停留主页时新发送的消息自动更新统计',async()=>{const before=Number((await page.locator('.calendar-summary strong').innerText()).replaceAll(',',''));await api(`/conversations/${room.id}/messages`,owner,{text:'一条新消息',clientMessageId:randomUUID()},201);await page.waitForFunction(total=>Number(document.querySelector('.calendar-summary strong')?.textContent.replaceAll(',',''))===total,before+1);});
 await check('好友主页底部只显示聊天日历，点按可查看当天的消息量',async()=>{
  await social('back').first().click();await page.locator('[data-tab="friends"]').click();await openProfile(peer.user.id);
  const profile=page.locator('.profile-hub');
  assert.equal(await profile.getByRole('button',{name:'和 TA 聊聊',exact:true}).count(),0);
  assert.equal(await profile.getByRole('button',{name:'举报与拉黑',exact:true}).count(),0);
  assert.equal(await profile.locator('.profile-body > :last-child').getAttribute('class'),'chat-calendar');
  assert.equal((await page.locator('.calendar-heading h3').innerText()).replace(/\s/g,''),'我们的聊天');
  const data=(await api(`/social/profiles/${peer.user.id}`,owner)).chatCalendar;
  const count=data.days.find(day=>day.date===data.today).count;
  assert.equal(await detail().count(),0);await page.locator('.calendar-day.is-today').click();
  assert.ok((await detail().innerText()).endsWith(`共同聊了 ${count} 条消息`));
  await page.screenshot({path:resolve(output,'04-shared-calendar.png')});
 });
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors,fixture:'Isolated in-memory accounts and dated messages; not user activity.'},null,2));
}catch(error){errors.push(error.stack);process.exitCode=1;console.error(error);await page?.screenshot({path:resolve(output,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,errors},null,2));}
finally{await browser?.close();await app?.close();}
