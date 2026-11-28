import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { createApp } from '../server/app.mjs';
import { browserRuntime } from './browser-runtime.mjs';
import { createQaReport, flushBrowserTasks } from './qa-harness.mjs';
import { editProfileFields } from './profile-qa.mjs';

const output = resolve(process.env.CHAT_ING_QA_ARTIFACTS_DIR || 'artifacts/profile-redesign');
const results = [], errors = [], contexts = [];
const report = await createQaReport(resolve(output, 'qa-profile-redesign.json'), { results, errors });
let app, browser, origin, page, owner, friend, stranger;
const social = (action) => page.locator(`[data-social-action="${action}"]`);
const field = key => page.locator(`[data-social-action="profile-field"][data-field="${key}"]`);
async function api(path, account, body) {
  const response = await fetch(`${origin}/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(account ? { Authorization:`Bearer ${account.token}` } : {}), ...(body === undefined ? {} : { 'Content-Type':'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await response.json(); assert.ok(response.ok,JSON.stringify(result)); return result.data;
}
async function record(name, run) { report.setStep(name); await run(); results.push({name,passed:true}); console.log('PASS '+name); await report.write('running'); }
async function shot(name) { if (await page.locator('#toast').count()) await page.locator('#toast').waitFor({state:'hidden',timeout:5000}).catch(()=>{}); await flushBrowserTasks(page); await page.screenshot({path:resolve(output,name+'.png'),fullPage:true}); }
async function ownProfile() { await page.getByRole('button',{name:'查看我的个人主页',exact:true}).click(); await social('edit-profile').waitFor(); }
async function overview() { await page.locator('[data-social-form="profile"]').waitFor(); }
async function saveField() { await page.locator('.profile-field-save').click(); await overview(); }
async function saveAll() { await page.locator('[data-social-form="profile"] button[type="submit"]').click(); await page.locator('#social-modal-root').waitFor({state:'detached'}); }
async function checkWidth() {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.profile-editor-body,.profile-hub')].every(node => node.scrollWidth <= node.clientWidth+1)), 'profile has horizontal overflow');
}
try {
  await mkdir(output,{recursive:true}); app = await createApp({dbPath:':memory:'}); const address = await app.listen(0,'127.0.0.1'); origin = `http://127.0.0.1:${address.port}`;
  const {chromium,executablePath} = browserRuntime(); browser = await chromium.launch({executablePath,headless:true,chromiumSandbox:true});
  for (const [username,nickname] of [['profile_moon','小曾'],['profile_friend','朋友'],['profile_stranger','访客']]) {
    const account = await api('/auth/register',null,{username,nickname,password:'Profile-redesign-2026'});
    if (!owner) owner=account; else if (!friend) friend=account; else stranger=account;
  }
  const request=await api('/friends/requests',owner,{userId:friend.user.id}); await api(`/friends/requests/${request.id}/accept`,friend,{});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce'}); contexts.push(context);
  page=await context.newPage(); page.setDefaultTimeout(10000); page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(({token, version})=>{
    sessionStorage.setItem('chat-ing:single:token',token);
  },{token:owner.token});
  await page.goto(origin); await page.locator('#brand-splash').waitFor({state:'detached'}); await page.locator('.my-identity').waitFor(); await ownProfile();
  await record('编辑主页位于右上角，封面铺满资料区域并提供直接预览入口',async()=>{
    const hero=await page.locator('.profile-hero').boundingBox(), button=await social('edit-profile').boundingBox(), cover=await page.locator('.profile-cover').boundingBox();
    assert.ok(button.x > hero.x+hero.width/2 && button.y < hero.y+60);
    assert.ok(cover.height>=400 && Math.abs(cover.height-hero.height)<1 && Math.abs(cover.width-hero.width)<1);
    const bio = await page.locator('.profile-bio,.profile-bio-placeholder').boundingBox();
    assert.ok(bio.y >= cover.y && bio.y+bio.height < cover.y+cover.height);
    assert.equal(await social('profile-photo').count(),2);
    assert.equal(await page.locator('.profile-menu [data-social-action="edit-profile"]').count(),0);
  });
  await record('开启动效时，资料页切换始终覆盖个人主页',async()=>{
    await page.emulateMedia({reducedMotion:'no-preference'});
    try {
      await social('edit-profile').click(); await overview();
      const uncovered=await page.evaluate(async()=>{
        const root=document.getElementById('social-modal-root');
        const backdrop=root.querySelector('.profile-screen-overlay');
        const failures=[];
        const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
        async function check(label) {
          for (let frame=0;frame<3;frame++) {
            const currentRoot=document.getElementById('social-modal-root');
            const currentBackdrop=currentRoot?.querySelector('.profile-screen-overlay');
            if (root!==currentRoot || backdrop!==currentBackdrop ||
                getComputedStyle(root).opacity!=='1' || getComputedStyle(backdrop).opacity!=='1') {
              failures.push(label);
              break;
            }
            await nextFrame();
          }
        }
        for (const entry of ['identity','basics','schoolWork','interests','privacy','avatar','cover','preview']) {
          const selector=entry==='preview'?'[data-social-action="profile-preview"]':
            `[data-social-action="profile-field"][data-field="${entry}"]`;
          document.querySelector(selector).click();
          const target=entry==='preview'?'.profile-editor-body>.profile-hub':`#profile-field-form[data-field="${entry}"]`;
          if (!document.querySelector(target)) failures.push(entry+' 未打开');
          await check(entry);
          document.querySelector('[data-social-action="profile-overview"]').click();
          if (!document.getElementById('profile-overview-form')) failures.push(entry+' 未返回资料列表');
          await check(entry+' 返回');
        }
        return failures;
      });
      assert.equal(await page.locator('body').getAttribute('data-motion'),'on');
      assert.deepEqual(uncovered,[]);
      await social('close-editor').click();
    } finally {
      await page.emulateMedia({reducedMotion:'reduce'});
    }
  });
  await record('资料首页显示一张名片与四个入口，同组多项可一次保存',async()=>{
    await social('edit-profile').click(); await overview();
    assert.equal(await page.locator('.edit-profile-card').count(),1);
    assert.deepEqual(await page.locator('.edit-profile-row-copy strong').allTextContents(),['基本资料','学校与职业','爱好与聊天偏好','展示设置']);
    await editProfileFields(page,'identity',{nickname:'小曾同学',bio:'把平凡的日子，过成喜欢的样子。\n慢慢聊，也慢慢记录。'});
    await editProfileFields(page,'schoolWork',{school:'北京邮电大学',occupation:'学生'});
    await field('interests').click();
    const hobbies = page.locator('[name="interests"]');
    const preferences = page.locator('[name="chatPreferences"]');
    const accepted = '音乐，摄影，散步，阅读，旅行';
    await hobbies.fill(accepted + '，绘画');
    await page.locator('.profile-field-save').click();
    await page.getByRole('alert').filter({hasText:'最多填写 5 个爱好'}).waitFor();
    await hobbies.fill(accepted);
    await preferences.pressSequentially('慢'.repeat(61));
    assert.equal((await preferences.inputValue()).length, 60);
    assert.equal(await page.locator('#profile-chat-preferences-count').textContent(), '60 / 60 字');
    await page.locator('.profile-field-save').click();
    await overview();
    await editProfileFields(page,'basics',{gender:'女',birthday:'2004-11-02',region:'北京'});
    assert.match(await field('basics').innerText(),/女 · 2004-11-02 · 北京/);
    assert.match(await field('schoolWork').innerText(),/北京邮电大学 · 学生/);
    const profile=await api(`/social/profiles/${owner.user.id}`,owner);
    assert.equal(profile.birthday,'2004-11-02');
    assert.equal(profile.display.age,false);
    assert.equal(profile.interests.length, 5);
    assert.equal(profile.chatPreferences, '慢'.repeat(60));
    await editProfileFields(page,'privacy',{display_age:true,display_school:true,display_occupation:true});
    await shot('02-edit-profile'); await checkWidth();
  });
  await record('取消组内编辑与主页预览保留已保存资料',async()=>{
    await field('basics').click(); await shot('03-edit-basics'); await social('profile-overview').click();
    await field('identity').click(); await page.locator('[name="nickname"]').fill('不应保存的名字'); await social('profile-overview').click();
    assert.match(await field('identity').innerText(),/小曾同学/);
    await social('profile-preview').click(); assert.match(await page.locator('#social-modal-root .profile-identity').innerText(),/小曾同学/);
    assert.equal(await page.locator('#social-modal-root .profile-facts').getByText('北京',{exact:true}).count(),0);
    assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).user.nickname,'小曾同学');
    await social('profile-overview').click(); await overview();
  });
  const png = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#b9c4d1"/><stop offset=".5" stop-color="#828d94"/><stop offset="1" stop-color="#54645c"/></linearGradient></defs><path fill="url(#a)" d="M0 0h900v900H0z"/><circle cx="710" cy="160" r="80" fill="#efdfbc" opacity=".8"/><path fill="#596a65" opacity=".6" d="M0 650 230 320 430 610 690 400 900 650v250H0Z"/></svg>')).png().toBuffer();
  await record('头像与背景图选择裁剪后，按该项保存才绑定到主页',async()=>{
    for(const [key,name] of [['avatar','avatarMediaId'],['cover','coverMediaId']]) {
      await field(key).click(); await page.locator(`[data-social-file][data-field="${name}"]`).setInputFiles({name:'profile-test.png',mimeType:'image/png',buffer:png});
      await page.locator('#crop-canvas').waitFor(); await social('save-crop').click(); await page.locator('#crop-root').waitFor({state:'detached'});
      assert.ok(await page.locator(`[name="${name}"]`).inputValue()); assert.equal((await api(`/social/profiles/${owner.user.id}`,owner))[name],''); await saveField();
    }
    await social('profile-preview').click(); await page.locator('#social-modal-root .profile-cover img.loaded').waitFor(); await shot('04-preview');
    assert.ok((await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId);
    await social('profile-overview').click(); await saveAll(); await page.locator('.profile-cover img.loaded').waitFor(); await shot('01-profile');
    const geometry=await page.evaluate(()=>{const cover=document.querySelector('.profile-cover').getBoundingClientRect(),bio=document.querySelector('.profile-bio').getBoundingClientRect();return{coverBottom:cover.bottom,bioBottom:bio.bottom}});
    assert.ok(geometry.coverBottom>geometry.bioBottom); await checkWidth();
  });
  await record('保存刷新持久化；好友、访客与标签隐藏遵守服务端权限',async()=>{
    const own=await api(`/social/profiles/${owner.user.id}`,owner), peer=await api(`/social/profiles/${owner.user.id}`,friend), other=await api(`/social/profiles/${owner.user.id}`,stranger);
    assert.equal(own.birthday,'2004-11-02'); assert.ok(own.avatarMediaId&&own.coverMediaId); assert.equal(peer.birthday,''); assert.equal(peer.school,'北京邮电大学'); assert.equal(peer.region,''); assert.equal(other.school,'');
    await page.reload(); await page.locator('#brand-splash').waitFor({state:'detached'}); await ownProfile(); assert.match(await page.locator('.profile-facts').innerText(),/北京邮电大学/);
    await social('edit-profile').click(); await editProfileFields(page,'privacy',{visibility_school:'self'});
    assert.equal((await api(`/social/profiles/${owner.user.id}`,friend)).school,'');
    await editProfileFields(page,'privacy',{visibility_school:'friends'});
    assert.equal((await api(`/social/profiles/${owner.user.id}`,friend)).school,'北京邮电大学');
    await editProfileFields(page,'privacy',{display_gender:false,display_school:false}); await saveAll();
    assert.doesNotMatch(await page.locator('.profile-facts').innerText(),/北京邮电大学|女/);
    const hidden=await api(`/social/profiles/${owner.user.id}`,friend); assert.equal(hidden.school,''); assert.equal(hidden.gender,'');
    await social('edit-profile').click(); await editProfileFields(page,'privacy',{display_gender:true,display_school:true}); await saveAll();
    await shot('01-profile'); await social('edit-profile').click(); await page.locator('.edit-avatar-button img.loaded').waitFor(); await shot('02-edit-profile'); await social('close-editor').click();
  });
  await record('窄屏与桌面的资料、基本资料和展示设置页面无横向溢出',async()=>{
    for(const width of [320,390,768,1440]) {
      await page.setViewportSize({width,height:width===320?568:844}); await checkWidth();
      await social('edit-profile').click(); await checkWidth(); if(width===320) await shot('05-edit-320');
      await field('basics').click(); await checkWidth(); await page.keyboard.press('Escape'); await overview();
      await field('privacy').click(); await checkWidth(); if(width===390) await shot('06-edit-display');
      await page.keyboard.press('Escape'); await overview(); await social('close-editor').click();
    }
  });
  await record('分组保存失败保留所有输入，重试成功立即显示最新资料',async()=>{
    await social('edit-profile').click(); await field('identity').click();
    const text='保存失败后也保留这段签名'; await page.locator('[name="bio"]').fill(text);
    const nickname='保存重试'; await page.locator('[name="nickname"]').fill(nickname);
    await page.route('**/api/social/profile',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'TEST_UNAVAILABLE',message:'暂时无法保存，请重试'}})}));
    await page.locator('.profile-field-save').click(); await page.getByRole('alert').filter({hasText:'暂时无法保存'}).waitFor();
    assert.equal(await page.locator('[name="bio"]').inputValue(),text);
    assert.equal(await page.locator('[name="nickname"]').inputValue(),nickname);
    assert.equal(await page.locator('.profile-field-save').isEnabled(),true);
    assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).user.nickname,'小曾同学');
    await page.unroute('**/api/social/profile'); await saveField();
    const profile=await api(`/social/profiles/${owner.user.id}`,owner);
    assert.equal(profile.bio,text); assert.equal(profile.user.nickname,nickname);
    await social('close-editor').click();
  });
  await record('更换背景入口可选纯色，保存后在名片上直接显示',async()=>{
    const before=(await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId;
    await social('edit-profile').click(); await field('cover').click();
    await page.getByRole('button',{name:'雾紫背景',exact:true}).click(); await social('use-cover-color').click();
    await page.waitForFunction(previous=>document.querySelector('[name="coverMediaId"]')?.value!==previous,before);
    assert.equal((await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId,before);
    await saveField();
    await page.locator('.edit-profile-cover-image.loaded').waitFor();
    assert.notEqual((await api(`/social/profiles/${owner.user.id}`,owner)).coverMediaId,before);
    await social('close-editor').click();
  });
  await record('浏览器无未处理异常',async()=>assert.deepEqual(errors,[]));
} catch(error) { results.push({name:report.currentStep,passed:false,error:error.stack}); console.error(error); process.exitCode=1; if(page) await shot('failure').catch(()=>{}); }
finally { await Promise.allSettled(contexts.map(context=>context.close())); await browser?.close(); await app?.close(); report.complete(); await report.write(process.exitCode?'failed':'passed'); }
