import assert from 'node:assert/strict';
import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import sharp from 'sharp';

const root=resolve('artifacts/privacy-release/20261018'),materials=join(root,'materials');
const policy=JSON.parse(await readFile('web/legal/policies.json','utf8'));
const pkg=JSON.parse(await readFile('package.json','utf8'));
assert.equal(pkg.version,'0.2.29');
const log=await readFile(join(root,'all-tests.log'),'utf8');
const passed=Number(log.match(/ℹ pass (\d+)/)?.[1]),failed=Number(log.match(/ℹ fail (\d+)/)?.[1]);
assert.ok(passed>0&&failed===0,'Full regression must pass before creating the handoff');
const browser=JSON.parse(await readFile(join(root,'browser/report.json'),'utf8'));
assert.equal(browser.failed,0);
const network=JSON.parse(await readFile(join(root,'public-check.json'),'utf8'));
assert.match(await readFile(join(root,'build-native.log'),'utf8'),/BUILD SUCCESSFUL/);
assert.match(await readFile(join(root,'build-production.log'),'utf8'),/正式 APP 构建及签名校验通过/);
const legalDir=join(materials,'policies'),icons=join(materials,'icons');
await mkdir(legalDir,{recursive:true});await mkdir(icons,{recursive:true});
for(const doc of policy.documents)await copyFile(`web/legal/${doc.id}.html`,join(legalDir,`${doc.id}.html`));
await copyFile('web/icon.svg',join(icons,'Typair-original.svg'));
for(const size of [512,1024])await sharp('web/icon.svg').resize(size,size).png().toFile(join(icons,`Typair-${size}.png`));

const rows=[
 ['完整服务端与原生逻辑回归','通过',`${passed}通过，0失败；隔离测试数据库与系统SDK替身`,'all-tests.log'],
 ['首次同意／拒绝／版本记录／撤回','通过','默认未选年龄、不勾选；同意前不启动账号API，撤回后会话失效','browser/report.json'],
 ['未成年人保护边界','边界测试通过，服务待开通','客户端与服务端拦截未核验未成年声明；当前没有实名认证和监护人核验提供方','tests/legal.test.mjs'],
 ['真实双账号聊天、实时输入及图片','通过','真实HTTP/SSE与图片上传，使用隔离成年测试账号','browser/report.json'],
 ['登录恢复、华为绑定及密码找回','自动测试通过','本轮全量回归覆盖；真实华为SDK与发布证书组合仍需手机复验','all-tests.log'],
 ['账号注销与撤销凭据','自动测试通过','使用一次性测试账号，不修改或注销真实账号；对方正式消息按说明保留','all-tests.log'],
 ['好友消息通知','逻辑通过，硬件待验收','推送过滤、固定内容、重复抑制及权限分支由自动测试覆盖；锁屏、进程关闭及点击冷启动需真机','all-tests.log'],
 ['五个政策全文','本地通过，公网待部署','离线内置与公开HTML；真实浏览器390px无横向溢出，无追踪脚本','browser/report.json'],
 ['正式APP与设备HAP','构建通过','正式APP完成发布证书、应用市场Profile、签名及完整性校验；设备包另用调试签名','build-production.log'],
 ['公网HTTPS健康页',network.results[0].ok?'通过':'待修复',`本轮实测HTTP状态${network.results[0].status||network.results[0].error}；公网当前仍0.2.28`,'public-check.json'],
 ['公网政策和0.2.29服务端','待部署',network.results.slice(1,6).map(item=>`${item.path}: ${item.status||item.error}`).join('；'),'public-check.json'],
 ['最终原生商店截图','待手机','reference-previews为实际浏览器参考图，不能直接冒充原生手机商店截图','materials/reference-previews'],
 ['权限拒绝、切网、锁屏与后台通知','待手机','本轮HDC未检测到设备，不以系统SDK替身冒充硬件验收','verification.json'],
 ['专用商店审核账号','待目标云环境创建','自动化测试账号在测试后销毁，不是公网可登录审核账号','materials/审核操作说明.txt'],
 ['商店提交与隐私检测','未执行','材料准备不等于华为上架审核通过；尚未向商店上传或提交','materials/商店文案.txt']
];
const csv=value=>'"'+String(value).replace(/"/g,'""')+'"';
await writeFile(join(materials,'测试与待办清单.csv'),'\uFEFF'+[['检查项','结果','证据与限制','记录'],...rows].map(row=>row.map(csv).join(',')).join('\r\n')+'\r\n');
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pictures=[['01-consent.png','首次告知与主动同意'],['02-minor-pending.png','未成年人待核验说明'],['03-login.png','登录入口与协议链接'],['04-messages.png','消息页参考'],['05-live-chat.png','实时聊天参考']];
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Typair 0.2.29 隐私与商店材料</title><style>*{box-sizing:border-box}body{background:#FCFAF6;color:#322F3C;font:15px/1.8 system-ui,sans-serif;margin:0}main{max-width:1080px;margin:auto;padding:36px 24px 70px}h1{font-size:29px;font-weight:550}h2{font-size:21px;margin-top:38px;font-weight:550}a{color:#75658E}p{max-width:850px}.meta{color:#716977}.notice{padding:18px;border:1px solid #E1D7DE;background:#F1EDF3;border-radius:12px}.links{display:flex;flex-wrap:wrap;gap:12px}.links a{border:1px solid #E5DFE7;border-radius:10px;padding:12px 16px;text-decoration:none;background:#FFFDFC}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border-bottom:1px solid #E5DFE7;padding:12px 10px;text-align:left;vertical-align:top}th{white-space:nowrap}td:last-child{min-width:180px}.table{overflow:auto}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:18px}.gallery img{display:block;width:100%;border:1px solid #E5DFE7;border-radius:16px}.gallery a{font-size:13px}.brand{display:flex;align-items:center;gap:15px}.brand img{width:70px;height:70px}.footer{border-top:1px solid #E5DFE7;padding-top:20px;margin-top:35px;font-size:13px}</style><main><div class="brand"><img src="icons/Typair-512.png" alt="Typair图标"><div>Typair<br><span class="meta">0.2.29 · 政策 ${escape(policy.version)}</span></div></div><h1>隐私与商店材料</h1><p class="meta">示例运营者（个人运营） · operator@example.com · 中国大陆北京</p><p>协议已接入原生应用的首次使用、登录页与设置，并提供离线阅读、同意版本记录和撤回入口。以下政策与文案可以直接打开核对；图标沿用现有品牌。</p><div class="notice">${passed}项服务端及原生逻辑测试、${browser.passed}项浏览器流程检查通过。正式APP已构建并校验签名。<strong>当前公网政策仍需部署，手机未连接，最终原生截图、权限和后台通知硬件验收、云端审核账号尚未完成。</strong>未成年人身份核验提供方尚未接通，本版不能宣称已向未成年人开放。</div><h2>政策全文</h2><div class="links">${policy.documents.map(doc=>`<a href="policies/${doc.id}.html">${escape(doc.title)}</a>`).join('')}</div><h2>可填写的商店材料</h2><div class="links"><a href="商店文案.txt">应用介绍与更新说明</a><a href="审核操作说明.txt">审核操作说明</a><a href="数据与第三方清单.csv">数据与第三方清单</a><a href="测试与待办清单.csv">测试与待办清单</a><a href="icons/Typair-512.png">512px图标</a><a href="icons/Typair-1024.png">1024px图标</a></div><p class="meta">文案中的政策网址须部署并确认外网可访问后再填写。审核账号须在目标云环境创建，不要使用测试报告中的临时账号。</p><h2>测试结果和剩余工作</h2><div class="table"><table><thead><tr><th>检查项</th><th>结果</th><th>证据与限制</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${escape(row[0])}</td><td>${escape(row[1])}</td><td>${escape(row[2])}</td></tr>`).join('')}</tbody></table></div><h2>真实浏览器参考图</h2><p class="meta">图片来自本轮真实程序与隔离测试账号，未经合成；用于核对布局。商店最终截图需要补拍原生手机应用，不能直接把这些图当作真机截图。</p><div class="gallery">${pictures.map(([file,title])=>`<a href="reference-previews/${file}"><img src="reference-previews/${file}" alt="${title}">${title}</a>`).join('')}</div><p><a href="reference-previews/06-public-privacy.png">公开政策窄屏长图</a></p><div class="footer">本材料不包含密码、服务器密钥或签名私钥。尚未提交华为商店，未发送客服邮件或向真实好友发送测试消息。</div></main></html>`;
await writeFile(join(materials,'index.html'),html+'\n');

const artifacts=[];
for(const [from,name,signing] of [
 ['harmony/entry/build/default/outputs/default/entry-default-signed.hap',`Typair-${pkg.version}-device-debug-signed.hap`,'debug-device'],
 ['harmony/build/outputs/release/harmony-release-signed.app',`Typair-${pkg.version}-store-release-signed.app`,'release-app-gallery']
]){
 const buffer=await readFile(from),target=join(root,name);await copyFile(from,target);
 artifacts.push({path:target,name,bytes:buffer.length,sha256:createHash('sha256').update(buffer).digest('hex'),version:pkg.version,versionCode:200029,bundleName:'com.chating.local',signing});
}
const report={checkedAt:new Date().toISOString(),version:pkg.version,versionCode:200029,policyVersion:policy.version,operator:policy.operator,email:policy.email,region:policy.region,status:'built_and_verified_pending_public_deployment_and_device_acceptance',regression:{passed,failed,log:join(root,'all-tests.log')},browser:{passed:browser.passed,failed:0,report:join(root,'browser/report.json')},productionBuild:{passed:true,signatureVerified:true,log:join(root,'build-production.log')},artifacts,device:{connected:false,installed:false,finalNativeScreenshots:false,physicalPermissionAndBackgroundPushChecks:false},publicCheck:network,requiresServerVersion:'0.2.29',cloudDeployed:false,minorVerification:{configured:false,declaredMinorServiceEnabled:false},storeSubmitted:false,reviewAccountsCreated:false,materials:join(materials,'index.html')};
await writeFile(join(root,'verification.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({materials:report.materials,passed,browserPassed:browser.passed,artifacts:artifacts.map(item=>({name:item.name,bytes:item.bytes,sha256:item.sha256}))}));
