import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {serviceConfiguration} from './configure-service.mjs';
import {releaseConfiguration,releaseConfigSource} from './configure-release-info.mjs';
import {publicReleasePaths} from './check-release-public.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export async function inspectReleaseReadiness(directory,{publicReport,now=Date.now()}={}){
  const checks=[];
  const check=(id,passed,detail,scope='local')=>checks.push({id,passed:Boolean(passed),detail,scope});
  const read=path=>readFile(resolve(directory,path),'utf8');
  let pkg,config,origin;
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
    config=JSON.parse(await read('web/release-config.json'));const expected=releaseConfiguration(config.appFilingNumber,config.appFilingUrl),native=await read('harmony/entry/src/main/ets/model/ReleaseConfig.ets');
    check('FILING_CONFIG_SYNC',JSON.stringify(config)===JSON.stringify(expected)&&native===releaseConfigSource(expected),'网页与原生如实展示同一备案原文');
  }catch{check('FILING_CONFIG_SYNC',false,'备案配置缺失或生成内容不一致');}
  const fresh=publicReport&&Number.isFinite(Date.parse(publicReport.checkedAt))&&now-Date.parse(publicReport.checkedAt)>=-60000&&now-Date.parse(publicReport.checkedAt)<86400_000;
  check('PUBLIC_RELEASE_ACCEPTANCE',publicReport?.schema===1&&publicReport?.passed===true&&publicReport?.mode==='public'&&fresh&&publicReport.origin===origin&&publicReport.version===pkg?.version&&Array.isArray(publicReport.results)&&publicReleasePaths.every(path=>publicReport.results.some(row=>row.path===path&&row.passed===true))&&publicReport.results.every(row=>row.passed===true),'须提供24小时内同域名、同版本的完整公网验收报告','public');
  const blockers=checks.filter(row=>!row.passed);
  return {schema:1,checkedAt:new Date(now).toISOString(),version:pkg?.version,origin,filing:config,readyForServerPreparation:checks.filter(row=>row.scope==='local').every(row=>row.passed),publicReleaseVerified:blockers.length===0,checks,blockers};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2),allowed=new Set(['--public-report','--output']);for(let i=0;i<args.length;i+=2)if(!allowed.has(args[i])||!args[i+1])throw new Error('用法：node scripts/verify-release-readiness.mjs [--public-report 文件] [--output 新报告路径]');
  const arg=flag=>args.includes(flag)?args[args.indexOf(flag)+1]:undefined,json=async path=>path?JSON.parse(await readFile(resolve(path),'utf8')):undefined;
  const report=await inspectReleaseReadiness(root,{publicReport:await json(arg('--public-report'))});
  const output=resolve(arg('--output')||resolve(root,'artifacts/release/readiness-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json'));await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({report:output,...report}));if(!(arg('--public-report')?report.publicReleaseVerified:report.readyForServerPreparation))process.exitCode=1;
}
