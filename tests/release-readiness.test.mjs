import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {releaseConfiguration,releaseConfigSource,configureReleaseInfo} from '../scripts/configure-release-info.mjs';
import {probePublicRelease,writePublicReport,policyIds} from '../scripts/check-release-public.mjs';
import {inspectReleaseReadiness,inspectIdentityConfiguration} from '../scripts/verify-release-readiness.mjs';
import {isServerReleasePath,collectServerReleaseFiles} from '../scripts/prepare-server-release.mjs';
import {serviceConfiguration} from '../scripts/configure-service.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),origin='https://api.typair.example',version='0.2.30',policyVersion='2026-10-29.test';
const identityEnv={IDENTITY_PROVIDER:'aliyun-sms',ALIYUN_SMS_ACCESS_KEY_ID:'fixture-id',ALIYUN_SMS_ACCESS_KEY_SECRET:'fixture-secret',ALIYUN_SMS_SIGN_NAME:'Fixture',ALIYUN_SMS_TEMPLATE_CODE:'SMS_12345',IDENTITY_PHONE_PEPPER:'fixture-pepper-not-a-real-secret-12345'};
const storeEvidence={appFilingVerified:true,qualificationConfirmed:true,realIdentityVerificationConfirmed:true,nativeAcceptancePassed:true,reviewAccountsVerified:true,storeAssetsReady:true};
async function fixture(t,filing='京ICP备12345678号'){
  const dir=await mkdtemp(join(tmpdir(),'typair-readiness-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const put=async(path,value)=>{const target=join(dir,path);await mkdir(dirname(target),{recursive:true});await writeFile(target,value);};
  await put('package.json',JSON.stringify({version}));await put('server/app.mjs',`export const VERSION = '${version}';`);
  await put('harmony/AppScope/app.json5',JSON.stringify({app:{versionName:version}}));
  await put('harmony/entry/src/main/ets/network/ServiceEndpoint.ets',`export class ServiceEndpoint { static readonly production: boolean = true; static readonly origin: string = '${origin}'; }`);
  await put('harmony/entry/src/main/resources/base/profile/network_config.json',JSON.stringify(serviceConfiguration(origin,true).network));
  await put('web/legal/policies.json',JSON.stringify({version:policyVersion}));
  for(const id of policyIds)await put('web/legal/'+id+'.html','<!doctype html><html>'+policyVersion+'</html>');
  await put('deploy/Caddyfile',policyIds.map(id=>'/legal/'+id+'.html').join(' ')+'\nrespond 404');
  await configureReleaseInfo(dir,releaseConfiguration(filing));return dir;
}
function fakeFetch({overridePath,overrideStatus,actualVersion=version,identityVerification=1,maintenance=false}={}){
  return async input=>{
    const url=new URL(input),path=url.pathname;
    if(url.protocol==='http:')return new Response('',{status:308,headers:{location:origin+path}});
    let status=404,body='',headers={};
    if(path==='/health'||path==='/api/health'){status=200;body=JSON.stringify({data:{ok:true,version:actualVersion,capabilities:{identityVerification}}});}
    else if(path==='/api/legal/status'){status=200;body=JSON.stringify({data:{enforced:true,policyVersion,links:policyIds.map(id=>({id,url:'/legal/'+id+'.html'}))}});}
    else if(policyIds.some(id=>path==='/legal/'+id+'.html')){status=200;body='<html>'+policyVersion+'</html>';headers={'content-type':'text/html; charset=utf-8'};}
    else if(path.startsWith('/api/'))status=maintenance?503:401;
    if(path===overridePath)status=overrideStatus;
    return new Response(body,{status,headers});
  };
}
const probe=options=>probePublicRelease({origin,version,policyVersion,fetchImpl:fakeFetch(),...options});

test('filing preserves the supplied ICP number without inventing an APP suffix or verification',async t=>{
  const config=releaseConfiguration('京ICP备12345678号');assert.equal(config.appFilingNumber,'京ICP备12345678号');assert.equal(config.appFilingKind,'icp');assert.equal(config.appFilingVerified,false);
  const dir=await fixture(t);assert.deepEqual(JSON.parse(await readFile(join(dir,'web/release-config.json'),'utf8')),config);
  assert.equal(await readFile(join(dir,'harmony/entry/src/main/ets/model/ReleaseConfig.ets'),'utf8'),releaseConfigSource(config));
  assert.deepEqual(releaseConfiguration(),{appFilingNumber:'',appFilingUrl:'',appFilingKind:'',appFilingVerified:false});
  assert.throws(()=>releaseConfiguration('京ICP备12345678号','https://evil.invalid/'));
  assert.throws(()=>releaseConfiguration('京ICP备12345678号\n<script>'));
});
test('public verification rejects old versions, missing policies, exposed web pages and lost authentication',async()=>{
  const passed=await probe();assert.equal(passed.passed,true);assert.equal(passed.results.length,17);
  for(const options of[{actualVersion:'0.2.28'},{identityVerification:0},{overridePath:'/legal/privacy.html',overrideStatus:404},{overridePath:'/',overrideStatus:200},{overridePath:'/api/safety/reports',overrideStatus:200}]){
    const report=await probe({fetchImpl:fakeFetch(options)});assert.equal(report.passed,false);assert.ok(report.results.some(row=>!row.passed));
  }
  const unreachable=await probe({fetchImpl:async()=>{const error=new Error('sensitive body must not be output');error.cause={code:'ENOTFOUND'};throw error;}});
  assert.equal(unreachable.passed,false);assert.ok(unreachable.results.every(row=>row.error==='ENOTFOUND'));assert.ok(!JSON.stringify(unreachable).includes('sensitive body'));
  await assert.rejects(()=>probe({origin:'https://user:password@api.typair.example'}));
});
test('maintenance checks cannot be mistaken for a completed public release',async t=>{
  const dir=await fixture(t,'京ICP备00000000号-1A');
  const publicReport=await probe({maintenance:true,fetchImpl:fakeFetch({maintenance:true})});assert.equal(publicReport.passed,true);assert.equal(publicReport.mode,'maintenance');
  const report=await inspectReleaseReadiness(dir,{publicReport,storeEvidence,runtimeEnv:identityEnv});assert.equal(report.readyForStoreSubmission,false);assert.ok(report.blockers.some(row=>row.id==='PUBLIC_RELEASE_ACCEPTANCE'));
});
test('readiness keeps incomplete APP filing and absent external/device evidence blocked',async t=>{
  const dir=await fixture(t),report=await inspectReleaseReadiness(dir,{publicReport:await probe(),storeEvidence,runtimeEnv:identityEnv});
  assert.equal(report.readyForServerPreparation,true);assert.equal(report.readyForStoreSubmission,false);assert.ok(report.blockers.some(row=>row.id==='APP_FILING_NUMBER'));
  const pending=await inspectReleaseReadiness(dir);for(const id of['PUBLIC_RELEASE_ACCEPTANCE','IDENTITY_GATEWAY_CONFIGURED','QUALIFICATION_CONFIRMED','NATIVE_ACCEPTANCE','REVIEW_ACCOUNTS'])assert.ok(pending.blockers.some(row=>row.id===id));
});
test('readiness rejects stale, partial or wrong-version reports and detects config drift',async t=>{
  const dir=await fixture(t,'京ICP备00000000号-1A'),publicReport=await probe();
  assert.equal((await inspectReleaseReadiness(dir,{publicReport,storeEvidence,runtimeEnv:identityEnv})).readyForStoreSubmission,true);
  for(const bad of[{...publicReport,version:'0.2.29'},{...publicReport,checkedAt:new Date(Date.now()-86400_001).toISOString()},{...publicReport,results:publicReport.results.slice(1)}])assert.ok((await inspectReleaseReadiness(dir,{publicReport:bad,storeEvidence,runtimeEnv:identityEnv})).blockers.some(row=>row.id==='PUBLIC_RELEASE_ACCEPTANCE'));
  await writeFile(join(dir,'harmony/entry/src/main/ets/model/ReleaseConfig.ets'),'stale');assert.ok((await inspectReleaseReadiness(dir)).blockers.some(row=>row.id==='FILING_CONFIG_SYNC'));
});
test('identity preflight emits boolean presence only and requires every mandatory production field',()=>{
  const report=inspectIdentityConfiguration(identityEnv);assert.equal(report.configured,true);assert.ok(!JSON.stringify(report).includes('fixture-secret'));assert.ok(Object.values(report.fields).every(value=>typeof value==='boolean'));
  for(const key of Object.keys(identityEnv)){const copy={...identityEnv};delete copy[key];assert.equal(inspectIdentityConfiguration(copy).configured,false,key);}
  assert.equal(inspectIdentityConfiguration({...identityEnv,ALIYUN_SMS_TEMPLATE_CODE:'wrong'}).configured,false);
});
test('server packaging uses explicit sources and excludes credentials, user data and history',async()=>{
  for(const path of['.env','deploy/.env','deploy/.env.example','deploy/secrets/huawei-push.json','data/chat-ing.sqlite','harmony/signing/private.json','artifacts/secret.json','server/client-private-key.pem','server/../.env'])assert.equal(isServerReleasePath(path),false,path);
  for(const path of['server/private-rooms.mjs','server/identity.mjs','web/release-config.json','deploy/release-production.sh'])assert.equal(isServerReleasePath(path),true,path);
  const files=await collectServerReleaseFiles(root);assert.ok(files.includes('web/release-config.json'));assert.ok(files.includes('server/private-rooms.mjs'));assert.ok(files.includes('scripts/safety-admin.mjs'));assert.ok(files.every(isServerReleasePath));assert.equal(new Set(files).size,files.length);
  assert.match(await readFile(join(root,'deploy/Dockerfile'),'utf8'),/COPY scripts\/safety-admin\.mjs \.\/scripts\/safety-admin\.mjs/);
});
test('public checks never overwrite a historical report',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'typair-public-report-'));t.after(()=>rm(directory,{recursive:true,force:true}));const path=join(directory,'old-report.json');await writeFile(path,'historical');
  const report=await probe();await assert.rejects(()=>writePublicReport(report,path),{code:'EEXIST'});assert.equal(await readFile(path,'utf8'),'historical');
});

// Exercise failure ordering without a Docker daemon or production paths.
const bash=process.platform==='win32'?'C:/Program Files/Git/bin/bash.exe':'/bin/bash';
async function deploymentSimulation(t,mode){
  const directory=await mkdtemp(join(tmpdir(),'typair-deploy-simulation-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const path of['bin','current/deploy','candidate/deploy'])await mkdir(join(directory,path),{recursive:true});
  for(const path of['production.env','current/deploy/compose.yaml','candidate/deploy/compose.yaml','candidate/deploy/Dockerfile','candidate/deploy/Caddyfile','candidate/release-manifest.json'])await writeFile(join(directory,path),'fixture');
  await writeFile(join(directory,'bin/id'),'#!/usr/bin/env bash\nprintf "0\\n"\n',{mode:0o755});
  await writeFile(join(directory,'bin/docker'),String.raw`#!/usr/bin/env bash
set -eu
args=" $* "
printf '%s\n' "$args" >> "$MOCK_LOG"
if [[ $1 == inspect ]];then
  if [[ $args == *'.Mounts'* ]];then printf typair_app_data;else printf sha256:previous;fi
elif [[ $1 == ps ]];then :
elif [[ $1 == exec ]];then
  if [[ $args == *' -i '* ]];then cat >/dev/null;if [[ $MOCK_MODE == internal-fail ]];then exit 41;fi;fi
elif [[ $1 == run ]];then
  if [[ $args == *' -i '* ]];then cat >/dev/null;fi
  if [[ $args == *'process.stdout.write(config.volumes'* ]];then
    if [[ $MOCK_MODE == sms-config-fail ]];then exit 44;fi
    printf typair_app_data
  elif [[ $args == *'.PUBLIC_ORIGIN'* ]];then printf https://api.typair.example
  elif [[ $args == *'target=/source,readonly'* ]];then
    for item in "$@";do if [[ $item == type=bind,source=*,target=/snapshot ]];then state=$(printf '%s' "$item" | sed -e 's/^type=bind,source=//' -e 's/,target=\/snapshot$//');printf snapshot > "$state/data.tar";fi;done
    printf 'SNAPSHOT\n' >> "$MOCK_LOG"
  elif [[ $args == *'target=/restore'* ]];then printf 'RESTORE\n' >> "$MOCK_LOG"
  fi
elif [[ $1 == compose ]];then
  if [[ $args == *' config --format json '* ]];then printf '{}'
  elif [[ $args == *' ps -q app '* ]];then printf fixture-app
  elif [[ $args == *' ps -q caddy '* ]];then printf fixture-caddy
  elif [[ $args == *' scripts/check-release-public.mjs '* ]];then
    if [[ $args == *' --maintenance '* ]];then
      if [[ $MOCK_MODE == maintenance-fail ]];then exit 42;fi
    elif [[ $MOCK_MODE == cutover-fail ]];then exit 43;fi
  elif [[ $args == *' up -d '* && $args == *'rollback-image.yaml'* ]];then printf 'OLD_UP\n' >> "$MOCK_LOG"
  fi
fi
`,{mode:0o755});
  const runner=String.raw`#!/usr/bin/env bash
set -eu
test_root=$(cd "$(dirname "$0")" && pwd)
export PATH="$test_root/bin:$PATH" MOCK_LOG="$test_root/actions.log" MOCK_MODE="$2"
bash "$1" --project-dir "$test_root/current" --release-dir "$test_root/candidate" --env-file "$test_root/production.env" --compose-project typair --expected-version 0.2.30 --apply
`;
  await writeFile(join(directory,'run.sh'),runner,{mode:0o755});
  const result=spawnSync(bash,[join(directory,'run.sh').replaceAll('\\','/'),join(root,'deploy/release-production.sh').replaceAll('\\','/'),mode],{encoding:'utf8',windowsHide:true,timeout:30000});
  const log=await readFile(join(directory,'actions.log'),'utf8').catch(()=>''),states=await import('node:fs/promises').then(async fs=>{const parent=join(directory,'current/deploy/releases');try{const names=await fs.readdir(parent);return await readFile(join(parent,names[0],'status'),'utf8');}catch{return '';}});
  return {result,log,status:states};
}
test('deployment simulations restore old data/images only before public cutover',{skip:!existsSync(bash)},async t=>{
  const invalidSms=await deploymentSimulation(t,'sms-config-fail');assert.notEqual(invalidSms.result.status,0);assert.ok(!invalidSms.log.includes(' stop '));assert.ok(!invalidSms.log.includes('SNAPSHOT\n'));
  const success=await deploymentSimulation(t,'success');assert.equal(success.result.status,0,success.result.stderr);assert.match(success.status,/deployed-and-publicly-verified/);assert.ok(!success.log.includes('RESTORE\n'));
  assert.match(success.log,/--project-directory [^\r\n]+\/current\/deploy --env-file/);
  assert.match(success.log,/--project-directory [^\r\n]+\/candidate\/deploy --env-file/);
  for(const mode of['internal-fail','maintenance-fail']){const failed=await deploymentSimulation(t,mode);assert.notEqual(failed.result.status,0);assert.match(failed.status,/rolled-back/);assert.match(failed.log,/SNAPSHOT\n/);assert.match(failed.log,/RESTORE\n/);assert.match(failed.log,/OLD_UP\n/);assert.ok(!failed.log.includes('--force-recreate caddy'));}
  const after=await deploymentSimulation(t,'cutover-fail');assert.notEqual(after.result.status,0);assert.match(after.status,/post-cutover-maintenance-required/);assert.ok(!after.log.includes('RESTORE\n'));assert.ok(!after.log.includes('OLD_UP\n'));
});
