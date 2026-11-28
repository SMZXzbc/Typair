import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {serviceConfiguration} from './configure-service.mjs';
import {releaseConfiguration,releaseConfigSource} from './configure-release-info.mjs';
import {policyIds} from './check-release-public.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function inspectIdentityConfiguration(env={}){
  const fields={provider:env.IDENTITY_PROVIDER==='aliyun-sms',accessKeyId:Boolean(env.ALIYUN_SMS_ACCESS_KEY_ID),accessKeySecret:Boolean(env.ALIYUN_SMS_ACCESS_KEY_SECRET),signName:Boolean(env.ALIYUN_SMS_SIGN_NAME),templateCode:/^SMS_\d+$/.test(env.ALIYUN_SMS_TEMPLATE_CODE||''),phonePepper:typeof env.IDENTITY_PHONE_PEPPER==='string'&&env.IDENTITY_PHONE_PEPPER.length>=32};
  return {configured:Object.values(fields).every(Boolean),fields,securityTokenOptional:true};
}
export async function inspectReleaseReadiness(directory,{publicReport,storeEvidence={},runtimeEnv={},now=Date.now()}={}){
  const checks=[];
  const check=(id,passed,detail,scope='local')=>checks.push({id,passed:Boolean(passed),detail,scope});
  const read=path=>readFile(resolve(directory,path),'utf8');
  let pkg,policy,config,origin;
  try{
    pkg=JSON.parse(await read('package.json'));const server=await read('server/app.mjs'),app=JSON.parse(await read('harmony/AppScope/app.json5'));
    check('VERSION_MATCH',/^\d+\.\d+\.\d+$/.test(pkg.version)&&server.includes(`export const VERSION = '${pkg.version}'`)&&app.app.versionName===pkg.version,'根项目、服务端和原生版本一致');
  }catch{check('VERSION_MATCH',false,'无法读取或核对版本');}
  try{
    const source=await read('harmony/entry/src/main/ets/network/ServiceEndpoint.ets');origin=/origin: string = '([^']+)'/.exec(source)?.[1];
    const actual=JSON.parse(await read('harmony/entry/src/main/resources/base/profile/network_config.json'));
    const expected=serviceConfiguration(origin,true).network;
    check('PRODUCTION_ENDPOINT',source.includes('production: boolean = true')&&JSON.stringify(actual)===JSON.stringify(expected),'正式HTTPS来源和禁止明文策略一致');
  }catch{check('PRODUCTION_ENDPOINT',false,'尚未核对正式HTTPS地址与证书信任配置');}
  try{
    policy=JSON.parse(await read('web/legal/policies.json'));let generated=true;
    for(const id of policyIds){const html=await read(`web/legal/${id}.html`);if(!html.includes(policy.version))generated=false;}
    const caddy=await read('deploy/Caddyfile');check('POLICY_FILES_AND_PROXY',generated&&policyIds.every(id=>caddy.includes('/legal/'+id+'.html'))&&caddy.includes('respond 404'),'五份政策正文与精确代理路由已准备');
  }catch{check('POLICY_FILES_AND_PROXY',false,'政策正文或代理路由缺失');}
  try{
    config=JSON.parse(await read('web/release-config.json'));const expected=releaseConfiguration(config.appFilingNumber,config.appFilingUrl),native=await read('harmony/entry/src/main/ets/model/ReleaseConfig.ets');
    check('FILING_CONFIG_SYNC',JSON.stringify(config)===JSON.stringify(expected)&&native===releaseConfigSource(expected),'网页与原生如实展示同一备案原文');
    const complete=config.appFilingKind==='app'&&/-\d+A$/i.test(config.appFilingNumber);
    check('APP_FILING_NUMBER',complete,complete?'已提供完整APP号码格式；官方记录仍须另核实':'APP完整备案号待核实；网站ICP备案原文不代替APP备案', 'store');
  }catch{check('FILING_CONFIG_SYNC',false,'备案配置缺失或生成内容不一致');check('APP_FILING_NUMBER',false,'APP完整备案号待核实','store');}
  const fresh=publicReport&&Number.isFinite(Date.parse(publicReport.checkedAt))&&now-Date.parse(publicReport.checkedAt)>=-60000&&now-Date.parse(publicReport.checkedAt)<86400_000;
  const expectedPaths=['/health','/api/health','/api/legal/status',...policyIds.map(id=>'/legal/'+id+'.html'),'/api/events','/api/account/consent','/api/safety/status','/api/safety/reports','/','/index.html','/lab.html','/app.js','http:/health'];
  check('PUBLIC_RELEASE_ACCEPTANCE',publicReport?.schema===1&&publicReport?.passed===true&&publicReport?.mode==='public'&&fresh&&publicReport.origin===origin&&publicReport.version===pkg?.version&&publicReport.policyVersion===policy?.version&&Array.isArray(publicReport.results)&&expectedPaths.every(path=>publicReport.results.some(row=>row.path===path&&row.passed===true))&&publicReport.results.every(row=>row.passed===true),'须提供24小时内同域名、同版本、同政策的完整公网验收报告','public');
  const identity=inspectIdentityConfiguration(runtimeEnv);
  check('IDENTITY_GATEWAY_CONFIGURED',identity.configured,identity.configured?'短信通道必填配置齐全；实际接通和身份核验仍须另验收':'身份短信通道尚未完成生产配置；本检查只输出配置布尔值，实际接通须另验收','service');
  for(const [id,key,label]of[
    ['APP_FILING_CONFIRMED','appFilingVerified','APP备案须经官方记录核实'],
    ['QUALIFICATION_CONFIRMED','qualificationConfirmed','华为类别、主体资格及所需材料待控制台确认'],
    ['REAL_IDENTITY_CONFIRMED','realIdentityVerificationConfirmed','所有即时通讯用户的适用真实身份核验待实际接通和核实'],
    ['NATIVE_ACCEPTANCE','nativeAcceptancePassed','最终版本真机验收待完成'],
    ['REVIEW_ACCOUNTS','reviewAccountsVerified','两个正式环境审核账号待验证'],
    ['STORE_ASSETS','storeAssetsReady','最终原生截图、商店资料与隐私声明待核对']
  ])check(id,storeEvidence[key]===true,label,'store');
  const blockers=checks.filter(row=>!row.passed);
  return {schema:1,checkedAt:new Date(now).toISOString(),version:pkg?.version,policyVersion:policy?.version,origin,filing:config,identityConfiguration:identity,readyForServerPreparation:checks.filter(row=>row.scope==='local').every(row=>row.passed),readyForStoreSubmission:blockers.length===0,checks,blockers,evidenceNote:'Store evidence fields are operator-supplied assertions; this tool does not grant regulatory or store approval.'};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2),allowed=new Set(['--public-report','--store-evidence','--output']);for(let i=0;i<args.length;i+=2)if(!allowed.has(args[i])||!args[i+1])throw new Error('用法：node scripts/verify-release-readiness.mjs [--public-report 文件] [--store-evidence 文件] [--output 新报告路径]');
  const arg=flag=>args.includes(flag)?args[args.indexOf(flag)+1]:undefined,json=async path=>path?JSON.parse(await readFile(resolve(path),'utf8')):undefined;
  const report=await inspectReleaseReadiness(root,{publicReport:await json(arg('--public-report')),storeEvidence:await json(arg('--store-evidence')),runtimeEnv:process.env});
  const output=resolve(arg('--output')||resolve(root,'artifacts/store-readiness/20261029/readiness-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json'));await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({report:output,...report}));if(!report.readyForStoreSubmission)process.exitCode=1;
}
