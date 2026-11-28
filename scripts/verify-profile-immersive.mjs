import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { createQaReport, holdFirstResponse, flushBrowserTasks } from './qa-harness.mjs';
import { COVER_COLORS } from '../web/profile-backgrounds.js';

const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/profile-immersive/20261018/browser');
const results=[],errors=[],contexts=[],report=await createQaReport(resolve(output,'report.json'),{results,errors});
let app,browser,origin,page,owner,friend,held;
const action=(name)=>page.locator(`[data-social-action="${name}"]`);
const photo=kind=>page.locator(`[data-social-action="profile-photo"][data-kind="${kind}"]`);
async function api(path,account,body){const r=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});const result=await r.json();assert.ok(r.ok,JSON.stringify(result));return result.data;}
async function check(name,run){report.setStep(name);await run();results.push({name,passed:true});console.log('PASS '+name);await report.write('running');}
async function shot(name){await flushBrowserTasks(page);await page.screenshot({path:resolve(output,name+'.png'),fullPage:true});}
async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});contexts.push(context);const p=await context.newPage();p.setDefaultTimeout(10000);p.on('pageerror',error=>errors.push(error.message));await p.addInitScript(token=>sessionStorage.setItem('chat-ing:single:token',token),account.token);await p.goto(origin);await p.locator('#brand-splash').waitFor({state:'detached'});await p.locator('.letter-topbar').waitFor();return p;}
const squares=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><path d="M0 0H500V500H0Z" fill="#e75051"/><path d="M500 0H1000V500H500Z" fill="#43af86"/><path d="M0 500H500V1000H0Z" fill="#497ad1"/><path d="M500 500H1000V1000H500Z" fill="#f0b942"/></svg>')).png().toBuffer();
const scene=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#c5a993"/><stop offset="1" stop-color="#584546"/></linearGradient></defs><path d="M0 0H1200V800H0Z" fill="url(#s)"/><circle cx="930" cy="160" r="75" fill="#f2d5aa"/><path d="M0 520L240 290L480 530L740 350L1200 600V800H0Z" fill="#554d52"/><path d="M0 680L340 500L630 650L930 470L1200 620V800H0Z" fill="#393b42"/><path d="M630 0Q700 150 630 360M640 100Q520 30 430 70M649 140Q780 30 900 60" fill="none" stroke="#6b514e" stroke-width="11"/></svg>')).png().toBuffer();
const input=()=>page.locator('.profile-photo-change input');
const select=async(buffer=squares)=>{await input().setInputFiles({name:'crop-fixture.png',mimeType:'image/png',buffer});await page.locator('#crop-canvas').waitFor();await flushBrowserTasks(page);};
const close=async()=>{await action('close-editor').click();await page.locator('.profile-photo-screen').waitFor({state:'detached'});};
try{
 await mkdir(output,{recursive:true});app=await createApp({dbPath:':memory:'});const {port}=await app.listen(0,'127.0.0.1');origin='http://127.0.0.1:'+port;
 const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true,chromiumSandbox:true});
 owner=await api('/auth/register',null,{username:'immersive_owner',nickname:'小曾',password:'Profile-gesture-2026'});friend=await api('/auth/register',null,{username:'immersive_friend',nickname:'朋友',password:'Profile-gesture-2026'});
 const request=await api('/friends/requests',owner,{userId:friend.user.id});await api(`/friends/requests/${request.id}/accept`,friend,{});
 const upload=await fetch(origin+'/api/social/media?purpose=cover',{method:'POST',headers:{Authorization:'Bearer '+owner.token,'Content-Type':'image/png'},body:scene});const media=(await upload.json()).data;
 await api('/social/profile',owner,{coverMediaId:media.id,bio:'把此刻留在字里。\n慢慢说，我在听。',school:'北京邮电大学',display:{school:true},visibility:{cover:'friends'}});
 page=await client(owner);await page.getByRole('button',{name:'查看我的个人主页',exact:true}).click();
 await check('加高背景铺在头像和文字下方，日历和独立入口保留',async()=>{
   await page.locator('.profile-cover img.loaded').waitFor();const hero=await page.locator('.profile-hero').boundingBox(),cover=await page.locator('.profile-cover').boundingBox(),bio=await page.locator('.profile-bio').boundingBox();
   assert.ok(Math.abs(hero.width-cover.width)<1&&Math.abs(hero.height-cover.height)<1&&cover.height>=400);assert.ok(bio.y>cover.y&&bio.y+bio.height<cover.y+cover.height);assert.equal(await page.locator('.chat-calendar').count(),1);assert.equal(await photo('avatar').count(),1);assert.equal(await photo('cover').count(),1);await shot('01-immersive-profile');
 });
 await check('点击头像即圆形大图；选图只在本机预览且没有滑杆',async()=>{
   await photo('avatar').click();await page.locator('.profile-photo-image.is-avatar').waitFor();await shot('02-avatar-view');
   let uploads=0;const listener=request=>{if(request.method()==='POST'&&request.url().includes('/api/social/media?'))uploads++;};page.on('request',listener);
   await select();assert.equal(await page.locator('#crop-root input[type=range]').count(),0);assert.equal(uploads,0);await shot('03-avatar-crop');await action('close-crop').click();assert.equal(uploads,0);page.off('request',listener);assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).avatarMediaId,'');
 });
 await check('双指缩放真实作用于取景范围；拖动后实际上传像素与预览相同',async()=>{
   await select();const canvas=page.locator('#crop-canvas'),box=await canvas.boundingBox(),cx=box.x+box.width/2,cy=box.y+box.height/2;
   const cdp=await page.context().newCDPSession(page);const points=d=>[{x:cx-d,y:cy,id:1},{x:cx+d,y:cy,id:2}];
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(35)});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(80)});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   assert.ok(Number(await canvas.getAttribute('data-zoom'))>1.5);await cdp.detach();
   await action('reset-crop').click();await canvas.focus();for(let i=0;i<5;i++)await page.keyboard.press('+');
   await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+230,cy+210,{steps:10});await page.mouse.up();await shot('04-avatar-positioned');
   await action('save-crop').click();await page.locator('#crop-root').waitFor({state:'detached'});await page.locator('.profile-photo-image img.loaded').waitFor();
   const own=await api(`/social/profiles/${owner.user.id}`,owner);assert.ok(own.avatarMediaId);
   const r=await fetch(origin+'/api/social/media/'+own.avatarMediaId,{headers:{Authorization:'Bearer '+owner.token}});const bytes=Buffer.from(await r.arrayBuffer()),info=await sharp(bytes).metadata();assert.equal(info.width,600);assert.equal(info.height,600);
   const pixel=await sharp(bytes).extract({left:300,top:300,width:1,height:1}).removeAlpha().raw().toBuffer();assert.ok(pixel[0]>210&&pixel[1]<110&&pixel[2]<110,'Expected the selected upper-left red quadrant');
   await shot('05-avatar-saved');await close();
 });
 await check('点击资料旁背景空白进入更换；4比3取景框接近全屏宽且可调整大小',async()=>{
   const hero=await page.locator('.profile-cover').boundingBox();await page.mouse.click(hero.x+hero.width-12,hero.y+hero.height/2);await page.locator('.profile-photo-image.is-cover').waitFor();await select(scene);
   const canvas=page.locator('#crop-canvas'),box=await canvas.boundingBox(),width=Number(await canvas.getAttribute('data-frame-width')),cx=box.x+box.width/2,cy=box.y+box.height/2;
   assert.ok(width>box.width*.9);await shot('06-cover-crop-wide');
   await page.mouse.move(cx+width/2,cy+width*3/8);await page.mouse.down();await page.mouse.move(cx+width/2-48,cy+width*3/8-36,{steps:8});await page.mouse.up();assert.ok(Number(await canvas.getAttribute('data-frame-width'))<width-30);await shot('06-cover-crop');
   await action('save-crop').click();await page.locator('#crop-root').waitFor({state:'detached'});const own=await api(`/social/profiles/${owner.user.id}`,owner);assert.notEqual(own.coverMediaId,media.id);
   const r=await fetch(origin+'/api/social/media/'+own.coverMediaId,{headers:{Authorization:'Bearer '+owner.token}});const info=await sharp(Buffer.from(await r.arrayBuffer())).metadata();assert.equal(info.width,1600);assert.equal(info.height,1200);await close();await page.locator('.profile-cover img.loaded').waitFor();
 });
 await check('8种纯色先选择再确认，保存真实纯色像素并在重开后保留',async()=>{
   await photo('cover').click({position:{x:50,y:78}});assert.equal(await action('cover-color').count(),8);const before=(await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId;
   let saved=before;
   for(const color of COVER_COLORS){
    const expected=[1,3,5].map(i=>parseInt(color.value.slice(i,i+2),16));
    await page.getByRole('button',{name:color.name+'背景',exact:true}).click();assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId,saved);
    const selected=await page.locator('.profile-photo-image').evaluate(node=>getComputedStyle(node).backgroundColor);assert.equal(selected,`rgb(${expected.join(', ')})`);
    await action('use-cover-color').click();await page.locator('.profile-photo-image img.loaded').waitFor();const next=(await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId;assert.notEqual(next,saved);saved=next;
    const r=await fetch(origin+'/api/social/media/'+saved,{headers:{Authorization:'Bearer '+owner.token}});const {data,info}=await sharp(Buffer.from(await r.arrayBuffer())).removeAlpha().raw().toBuffer({resolveWithObject:true});
    for(const offset of [0,Math.floor(info.width*info.height/2)*3,data.length-3])for(let i=0;i<3;i++)assert.ok(Math.abs(data[offset+i]-expected[i])<=3);
    await close();await page.locator('.profile-cover img.loaded').waitFor();
    const cover=page.locator('.profile-cover'),bounds=await cover.boundingBox();assert.ok(bounds.height>=400);
    const rendered=await sharp(await cover.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true}),offset=(Math.floor(rendered.info.height/2)*rendered.info.width+rendered.info.width-8)*rendered.info.channels;
    for(let i=0;i<3;i++)assert.ok(Math.abs(rendered.data[offset+i]-expected[i])<=3,JSON.stringify({color,pixel:[...rendered.data.subarray(offset,offset+3)]}));
    if(color.name==='暮海')await shot('09-sea-profile');
    await photo('cover').click({position:{x:50,y:78}});
   }
   await page.getByRole('button',{name:'烟粉背景',exact:true}).click();await shot('08-color-picker');await close();assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId,saved);
 });
 await check('纯色上传期间关闭大图，迟到响应不会绑定背景',async()=>{
   await photo('cover').click({position:{x:50,y:78}});const before=(await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId;await page.getByRole('button',{name:'雾蓝背景',exact:true}).click();
   held=await holdFirstResponse(page,'**/api/social/media?purpose=cover');await action('use-cover-color').click();await held.held();assert.equal(await input().isDisabled(),true);await close();await held.release();await held.dispose();held=null;await flushBrowserTasks(page);assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId,before);
 });
 await check('资料编辑中的纯色在单项保存后才应用',async()=>{
   const before=(await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId;await action('edit-profile').click();await page.locator('[data-social-action="profile-field"][data-field="cover"]').click();await page.getByRole('button',{name:'雾紫背景',exact:true}).click();
   const preview=page.locator('[data-media-field="coverMediaId"] .media-previews'),bounds=await preview.boundingBox();assert.ok(Math.abs(bounds.height-bounds.width*3/4)<1);assert.equal(await preview.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(151, 135, 181)');assert.equal(await preview.locator('img').isHidden(),true);await shot('10-editor-preview');
   await action('use-cover-color').click();await page.locator('.media-previews img.loaded').waitFor();
   assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId,before);await page.locator('.profile-field-save').click();await page.locator('[data-social-form="profile"]').waitFor();assert.notEqual((await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId,before);await action('close-editor').click();
 });
 await check('取消裁剪和迟到上传不会绑定新图片或重新打开页面',async()=>{
   await photo('avatar').click();const before=(await api(`/social/profiles/${owner.user.id}`,owner)).avatarMediaId;await select(scene);
   held=await holdFirstResponse(page,'**/api/social/media?purpose=avatar');await action('save-crop').click();await held.held();await action('close-crop').click();await held.release();await held.dispose();held=null;
   await flushBrowserTasks(page);assert.equal(await page.locator('#crop-root').count(),0);assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).avatarMediaId,before);await close();
 });
 await check('好友可看大图而不能更换头像背景，隐私权限仍由服务端校验',async()=>{
   const ownPage=page;page=await client(friend);await page.locator('[data-action="tab"][data-tab="friends"]').click();await page.locator(`[data-social-action="profile"][data-id="${owner.user.id}"]`).click();await photo('avatar').click();assert.equal(await input().count(),0);await page.locator('.profile-photo-image img.loaded').waitFor();await close();await photo('cover').click({position:{x:50,y:78}});assert.equal(await input().count(),0);assert.equal(await action('cover-color').count(),0);await page.locator('.profile-photo-image img.loaded').waitFor();
   await api('/social/profile',owner,{visibility:{cover:'self'}});await page.locator('.profile-photo-screen').waitFor({state:'detached'});await page.locator('.profile-cover img').waitFor({state:'detached'});
   page=ownPage;
 });
 await check('320到1440宽度及短屏裁剪无溢出，确认取消始终可见',async()=>{
   for(const [width,height] of [[320,568],[390,844],[768,900],[1440,900],[390,430]]){
     await page.setViewportSize({width,height});await photo('avatar').click();await select(scene);const confirm=await action('save-crop').boundingBox(),cancel=await action('close-crop').boundingBox(),canvas=await page.locator('#crop-canvas').boundingBox();assert.ok(confirm.y+confirm.height<=height&&cancel.y+cancel.height<=height&&canvas.height>50,JSON.stringify({width,height,confirm,cancel,canvas}));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(width===320)await shot('07-crop-320');await action('close-crop').click();await close();
   }
 });
 await check('浏览器无未处理异常',async()=>assert.deepEqual(errors,[]));
}catch(error){results.push({name:report.currentStep,passed:false,error:error.stack});console.error(error);process.exitCode=1;if(page)await shot('failure').catch(()=>{});}
finally{await held?.release();await held?.dispose();await Promise.allSettled(contexts.map(c=>c.close()));await browser?.close();await app?.close();report.complete();await report.write(process.exitCode?'failed':'passed');}
