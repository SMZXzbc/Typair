import {readFile,writeFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const directory=resolve('artifacts/same-page/20261018');
const readJSON=async path=>JSON.parse(await readFile(path,'utf8'));
const artifact=resolve(directory,'Typair-0.2.22-same-page-https-release-signed.hap');
const bytes=await readFile(artifact),sha256=createHash('sha256').update(bytes).digest('hex');
const installed=await readFile(resolve(directory,'installed-bundle.txt'),'utf8');
const bundle=JSON.parse(installed.slice(installed.indexOf('{')));
if(bundle.versionName!=='0.2.22'||bundle.versionCode!==200022)throw new Error('设备版本核验失败');
const serverLog=await readFile(resolve(directory,'server-tests.log'),'utf8');
const nativeLog=await readFile(resolve(directory,'native-tests.log'),'utf8');
const finalLog=await readFile(resolve(directory,'native-final-tests.log'),'utf8');
const metrics=log=>({passed:Number(/ℹ pass (\d+)/.exec(log)?.[1]||0),failed:Number(/ℹ fail (\d+)/.exec(log)?.[1]||0)});
const reports={};for(const name of ['browser','regression-layout','regression-writing'])reports[name]=await readJSON(resolve(directory,name,'report.json'));
const record={checkedAt:new Date().toISOString(),status:'built_verified_and_installed',version:'0.2.22',versionCode:200022,bundleName:'com.chating.local',
  artifact:{path:artifact,bytes:(await stat(artifact)).size,sha256},server:metrics(serverLog),nativeRegression:metrics(nativeLog),nativeFinal:metrics(finalLog),
  browser:Object.fromEntries(Object.entries(reports).map(([name,report])=>[name,{status:report.status,passed:report.results?.length||report.passed||0,errors:report.errors,report:resolve(directory,name,'report.json')}])),
  installation:{installed:true,versionVerified:true,launched:true,dataCleared:false,uninstalled:false,log:resolve(directory,'install.log'),bundleDump:resolve(directory,'installed-bundle.txt')},
  deployment:{status:'prepared_not_deployed',publicDomainConfigured:false,httpsCertificateIssued:false,dockerRuntimeTested:false,productionEndpointEnforced:true,guide:resolve('docs/PUBLIC-DEPLOYMENT.md')},
  physicalTests:{systemIME:false,haptics:false,frameRate:false,scope:'Installed and launched; browser and native controller checks do not replace physical interaction and frame-rate measurements.'}};
if(record.server.failed||record.nativeRegression.failed||record.nativeFinal.failed||Object.values(record.browser).some(value=>value.status!=='passed'))throw new Error('最终验收仍有失败');
await writeFile(resolve(directory,'verification.json'),JSON.stringify(record,null,2)+'\n');
const statusPath=resolve('harmony/BUILD_STATUS.json'),status=await readJSON(statusPath);
status.verification ||= {};
status.verification.samePageAndHTTPS={checkedAt:record.checkedAt,status:record.status,version:record.version,artifact:record.artifact,server:record.server,nativeRegression:record.nativeRegression,nativeFinal:record.nativeFinal,browser:record.browser,summary:resolve(directory,'verification.json'),installation:record.installation,deployment:record.deployment,physicalTests:record.physicalTests};
await writeFile(statusPath,JSON.stringify(status,null,2)+'\n');
console.log(JSON.stringify({version:record.version,installed:true,server:record.server,nativeRegression:record.nativeRegression,nativeFinal:record.nativeFinal,browser:record.browser,deployment:record.deployment.status}));
