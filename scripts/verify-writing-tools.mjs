import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createApp} from '../server/app.mjs';
import {browserRuntime} from './browser-runtime.mjs';
import {chatNavigate} from './chat-navigation-qa.mjs';
const output=resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR||'artifacts/writing-tools/20261018/browser');await mkdir(output,{recursive:true});
const results=[],errors=[],contexts=[];let app,browser,a,b,origin,room;
async function api(path,account,body){const response=await fetch(origin+'/api'+path,{method:body?'POST':'GET',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const value=await response.json();assert.ok(response.ok,JSON.stringify(value));return value.data;}
async function client(account){const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});contexts.push(context);const page=await context.newPage();page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(e.stack));await page.addInitScript(token=>sessionStorage.setItem('chat-ing:single:token',token),account.token);await page.goto(origin);await page.locator('#brand-splash').waitFor({state:'detached'});await page.locator(`[data-action=open-conversation][data-id="${room.id}"]`).click();await page.locator('#draft-input').waitFor();await page.evaluate(()=>document.fonts.ready);return page;}
async function check(name,run){await run();results.push({name,passed:true});console.log('PASS '+name);}
async function select(page,start,end=start,direction='forward'){await page.locator('#draft-input').evaluate((input,range)=>{input.focus({preventScroll:true});input.setSelectionRange(...range);input.dispatchEvent(new Event('select',{bubbles:true}));document.dispatchEvent(new Event('selectionchange'));},[start,end,direction]);}
const peerText=(page,value)=>page.waitForFunction(text=>document.querySelector('#peer-text')?.textContent===text,value);
const boxes=page=>page.evaluate(()=>['peer-panel','self-panel'].map(id=>{const r=document.getElementById(id).getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};}));
function stable(before,after){before.forEach((r,i)=>assert.ok(Math.abs(r.y-after[i].y)<1.5&&Math.abs(r.height-after[i].height)<1.5,JSON.stringify({before,after})));}
async function apply(kind,word,color){const text=await a.locator('#draft-input').inputValue(),start=text.indexOf(word);assert.ok(start>=0);await select(a,start,start+word.length);await a.locator(`[data-chat=mark][data-kind=${kind}]${color?`[data-color=${color}]`:''}`).click();await b.locator('#peer-text .text-mark-'+kind).first().waitFor();}
try{
 app=await createApp({dbPath:':memory:'});const{port}=await app.listen(0,'127.0.0.1');origin=`http://127.0.0.1:${port}`;
 const aa=await api('/auth/register',null,{username:'pen_writer_a',nickname:'小曾',password:'password123'}),bb=await api('/auth/register',null,{username:'pen_writer_b',nickname:'二哥',password:'password123'}),request=await api('/friends/requests',aa,{userId:bb.user.id});await api('/friends/requests/'+request.id+'/accept',bb,{});room=await api('/conversations/friend',aa,{userId:bb.user.id});
 const runtime=browserRuntime();browser=await runtime.chromium.launch({executablePath:runtime.executablePath,headless:true});a=await client(aa);b=await client(bb);await a.locator('#presence-label').filter({hasText:'此刻都在'}).waitFor();
 let text='今天一起看月亮，明天也想见你。\n这句话慢慢写。';
 await check('移动光标而不改字，对方看到真实插入位置和反向选区',async()=>{
  await a.locator('#draft-input').fill(text);await peerText(b,text);await select(a,2);await b.waitForFunction(()=>parseFloat(document.querySelector('.writing-caret').style.left)>5&&parseFloat(document.querySelector('.writing-caret').style.left)<80);
  const left=await b.locator('.writing-caret').evaluate(node=>parseFloat(node.style.left));await select(a,7);await b.waitForFunction(previous=>parseFloat(document.querySelector('.writing-caret').style.left)>previous+40,left);
  await select(a,2,7,'backward');await b.locator('.writing-selection i').first().waitFor();await b.waitForFunction(()=>parseFloat(document.querySelector('.writing-caret').style.left)<80);
  assert.equal(await b.locator('#peer-text').textContent(),text);await b.screenshot({path:resolve(output,'01-real-caret-selection.png')});
 });
 await check('画笔操作保留选区、焦点和固定双区，四种标记即时同步',async()=>{
  const before=await boxes(a);await apply('highlight','一起','yellow');assert.equal(await a.locator('#draft-input').evaluate(node=>document.activeElement===node),true);assert.equal(await a.locator('#draft-input').evaluate(node=>node.selectionEnd-node.selectionStart),2);
  await apply('underline','想见你');await apply('circle','月亮');await apply('strike','明天');assert.equal(await a.locator('#draft-input').evaluate(input=>input.selectionStart===input.selectionEnd),true);await a.locator('#draft-input').pressSequentially('后天');text=text.replace('明天','明天后天');await peerText(b,text);assert.equal(await b.locator('#peer-text .text-mark-strike').textContent(),'明天');stable(before,await boxes(a));
  for(const kind of ['highlight','underline','circle','strike']){assert.ok(await a.locator('#draft-mirror .text-mark-'+kind).count());assert.ok(await b.locator('#peer-text .text-mark-'+kind).count());}
  if(await a.locator('[data-chat=pen-close]').isVisible())await a.locator('[data-chat=pen-close]').click();assert.equal(await a.locator('#writing-pen-tools').isVisible(),false);await select(a,7);await a.locator('[data-chat=pen]').click();await a.screenshot({path:resolve(output,'02-pen-tools.png')});await a.locator('[data-chat=pen-close]').click();
  await select(a,text.length);await b.locator('#draft-input').fill('好呀，我们一起。');await peerText(a,'好呀，我们一起。');await a.screenshot({path:resolve(output,'03-marked-paper.png')});
 });
 await check('改荧光色、再次点击取消、撤销和局部清除都实时一致',async()=>{
  await apply('highlight','一起','purple');await b.waitForFunction(()=>document.querySelector('#peer-text .text-mark-highlight')?.getAttribute('style').includes('#CBB4EB'));
  await a.locator('[data-chat=mark-undo]').click();await b.waitForFunction(()=>document.querySelector('#peer-text .text-mark-highlight')?.getAttribute('style').includes('#F0D978'));
  await select(a,2,4);await a.locator('[data-chat=mark][data-kind=highlight][data-color=yellow]').click();await b.waitForFunction(()=>!document.querySelector('#peer-text .text-mark-highlight'));
  await a.locator('[data-chat=mark-undo]').click();await b.locator('#peer-text .text-mark-highlight').waitFor();
  await select(a,5,6);await a.locator('[data-chat=mark][data-kind=clear]').click();await b.waitForFunction(()=>document.querySelector('#peer-text .text-mark-circle')?.textContent==='亮');
  await a.locator('[data-chat=mark-undo]').click();await b.waitForFunction(()=>document.querySelector('#peer-text .text-mark-circle')?.textContent==='月亮');
 });
 await check('句首插字后所有标记仍锚定原词，普通退格直接删除',async()=>{
  await select(a,0);await a.locator('#draft-input').pressSequentially('嗯，');await peerText(b,'嗯，'+text);assert.equal(await b.locator('#peer-text .text-mark-circle').textContent(),'月亮');assert.equal(await b.locator('#peer-text .text-mark-strike').textContent(),'明天');
  const content=await a.locator('#draft-input').inputValue(),from=content.indexOf('明天');await select(a,from,from+2);await a.locator('#draft-input').press('Backspace');await peerText(b,content.replace('明天',''));assert.equal(await b.locator('#peer-text .text-mark-strike').count(),0);
 });
 await check('中文候选不外发，组合表情和换行光标保持完整',async()=>{
  const before=await a.locator('#draft-input').inputValue();await a.locator('#draft-input').evaluate(input=>{input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));input.value+='wo xiang ni';input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));});await new Promise(resolve=>setTimeout(resolve,200));assert.equal(await b.locator('#peer-text').textContent(),before);assert.ok((await a.locator('#draft-mirror').textContent()).includes('wo xiang ni'));
  await a.locator('#draft-input').evaluate((input,value)=>{input.value=value+'\n👩🏽‍💻我想你';input.setSelectionRange(input.value.length,input.value.length);input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'我想你'}));},before);await peerText(b,before+'\n👩🏽‍💻我想你');await apply('circle','👩🏽‍💻');
  const full=await a.locator('#draft-input').inputValue();await select(a,full.indexOf('👩🏽‍💻'));await b.waitForFunction(()=>parseFloat(document.querySelector('.writing-caret').style.top)>30);
 });
 await check('窄屏和长文滚动保持文字层对齐，工具不占用双区高度',async()=>{
  for(const size of [{width:320,height:430},{width:390,height:500},{width:430,height:900}]){await a.setViewportSize(size);await a.waitForTimeout(100);const before=await boxes(a);await a.locator('[data-chat=pen]').click();stable(before,await boxes(a));assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);if(await a.locator('[data-chat=pen-close]').isVisible())await a.locator('[data-chat=pen-close]').click();}
  await a.setViewportSize({width:390,height:844});await a.screenshot({path:resolve(output,'04-narrow-and-emoji.png')});
 });
 await check('右侧画笔始终单列，正文留出空隙，矮屏可滚动到撤销和清除',async()=>{
  for(const size of [{width:390,height:844},{width:320,height:430},{width:390,height:500},{width:844,height:390}]){
   await a.setViewportSize(size);await a.waitForTimeout(80);
   if(await a.locator('[data-chat=pen-close]').isVisible())await a.locator('[data-chat=pen-close]').click();
   const documentBoxes=async()=>{const scroll=await a.evaluate(()=>window.scrollY);return(await boxes(a)).map(rect=>({...rect,y:rect.y+scroll}));};
   // Wide, short browser windows keep the desktop phone frame scrollable.
   // Compare document positions so scrolling it into view is not a layout jump.
   const before=await documentBoxes();await select(a,2,4);
   if(await a.locator('#writing-pen-tools').isHidden())await a.locator('[data-chat=pen]').click();
   await a.locator('#writing-pen-tools').waitFor();stable(before,await documentBoxes());
   const geometry=await a.evaluate(()=>{
    const rect=node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
    const rail=document.querySelector('#writing-pen-tools');return{rail:rect(rail),surface:rect(document.querySelector('#live-surface')),peer:rect(document.querySelector('#peer-text')),own:rect(document.querySelector('#draft-input')),footer:rect(document.querySelector('.chat-toolbar')),buttons:[...rail.querySelectorAll('button')].map(rect)};
   });
   assert.ok(geometry.rail.width<=50,JSON.stringify(geometry));assert.equal(geometry.buttons.length,9);
   assert.ok(geometry.peer.right<geometry.rail.x&&geometry.own.right<geometry.rail.x,'Rail covers writing');
   assert.ok(geometry.rail.y>=geometry.surface.y&&geometry.rail.bottom<=geometry.footer.y+1,'Rail overlaps header or composer buttons');
   for(let i=0;i<geometry.buttons.length;i++){assert.ok(Math.abs(geometry.buttons[i].x+geometry.buttons[i].width/2-geometry.rail.x-geometry.rail.width/2)<2);if(i)assert.ok(geometry.buttons[i].y>geometry.buttons[i-1].y);}
   assert.equal(await a.locator('#writing-pen-tools').getAttribute('aria-orientation'),'vertical');
   assert.equal(await a.locator('#draft-input').evaluate(input=>input.selectionStart===2&&input.selectionEnd===4&&document.activeElement===input),true);
   await a.locator('[data-chat=mark][data-kind=clear]').scrollIntoViewIfNeeded();assert.equal(await a.locator('[data-chat=mark][data-kind=clear]').isVisible(),true);
   if(size.width===390&&size.height===844)await a.screenshot({path:resolve(output,'06-right-rail.png')});
   if(size.width===390&&size.height===844)await a.keyboard.press('Escape');else await a.locator('[data-chat=pen-close]').click();assert.equal(await a.locator('#writing-pen-tools').isHidden(),true);assert.equal(await a.locator('#live-surface').evaluate(node=>node.classList.contains('has-pen-tools')),false);
  }
  await a.setViewportSize({width:390,height:844});
 });
 await check('发送与历史保留标记，发送后新草稿样式重置，失焦隐藏光标',async()=>{
  await a.locator('#send-button').click();await a.locator('#chat-outgoing').filter({hasText:'已发送'}).waitFor();await b.waitForFunction(()=>document.querySelector('#peer-text .text-mark-circle'));
  await chatNavigate(a,'show-history');await a.locator('.history-paper .text-mark-highlight').waitFor();await a.locator('.history-paper .text-mark-underline').waitFor();await a.screenshot({path:resolve(output,'05-history-marks.png')});
  await chatNavigate(a,'back-live');assert.equal(await a.locator('#draft-input').inputValue(),'');assert.equal(await a.locator('#draft-input').inputValue(),'');assert.equal(await a.locator('#draft-mirror .text-mark').count(),0);await a.locator('#draft-input').fill('新的句子');await peerText(b,'新的句子');await a.locator('#draft-input').blur();await b.waitForFunction(()=>document.querySelector('.writing-caret')?.hidden===true);
 });
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',results,errors},null,2));
}catch(error){process.exitCode=1;errors.push(error.stack);console.error(error);await a?.screenshot({path:resolve(output,'failure-a.png')}).catch(()=>{});await b?.screenshot({path:resolve(output,'failure-b.png')}).catch(()=>{});await writeFile(resolve(output,'report.json'),JSON.stringify({status:'failed',results,errors},null,2));}
finally{for(const context of contexts)await context.close();await browser?.close();await app?.close();}
