import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {serviceConfiguration} from './configure-service.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const healthPaths = ['/health', '/api/health'];
const protectedPaths = ['/api/events', '/api/bootstrap', '/api/safety/blocks'];
const closedPaths = ['/', '/index.html', '/lab.html', '/app.js'];
export const publicReleasePaths = [...healthPaths, ...protectedPaths, ...closedPaths, 'http:/health'];
export async function probePublicRelease({origin,version,maintenance=false,timeoutMs=8000,allowLocalHttp=false,checkHttpRedirect=true,fetchImpl=fetch}){
  if(!allowLocalHttp)origin=serviceConfiguration(origin,true).origin;
  else {const url=new URL(origin);if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname))throw new Error('Test HTTP must be loopback');origin=url.origin;}
  if(!version)throw new Error('Expected release version is required');
  const requests=[
    ...healthPaths.map(path=>({path,expected:200,kind:'health'})),
    ...protectedPaths.map(path=>({path,expected:maintenance?503:401,kind:'auth'})),
    ...closedPaths.map(path=>({path,expected:404,kind:'closed'}))
  ];
  const results=await Promise.all(requests.map(async row=>{
    try{
      const response=await fetchImpl(origin+row.path,{redirect:'manual',signal:AbortSignal.timeout(timeoutMs)}),body=await response.text();
      let expectedContent=true,actualVersion;
      if(row.kind==='health'){
        let json;try{json=JSON.parse(body);}catch{}
        const data=json?.data;
        actualVersion=data?.version;
        expectedContent=data?.ok===true&&actualVersion===version&&data.capabilities?.blocks===1;
      }
      return {...row,status:response.status,actualVersion,expectedContent,passed:response.status===row.expected&&expectedContent};
    }catch(error){return {...row,passed:false,error:error.cause?.code||error.code||error.name};}
  }));
  if(checkHttpRedirect){
    const http=new URL(origin);http.protocol='http:';
    try{const response=await fetchImpl(http.origin+'/health',{redirect:'manual',signal:AbortSignal.timeout(timeoutMs)});let destination;try{destination=new URL(response.headers.get('location'),http.origin);}catch{}results.push({path:'http:/health',kind:'redirect',status:response.status,passed:[301,302,307,308].includes(response.status)&&destination?.origin===origin&&destination?.pathname==='/health'});}
    catch(error){results.push({path:'http:/health',kind:'redirect',passed:false,error:error.cause?.code||error.code||error.name});}
  }
  return {schema:1,checkedAt:new Date().toISOString(),origin,version,mode:maintenance?'maintenance':'public',passed:results.every(row=>row.passed),results,scope:'Unauthenticated external checks only; no accounts created and no user messages sent.'};
}
export async function writePublicReport(report,path){await mkdir(dirname(path),{recursive:true});await writeFile(path,JSON.stringify(report,null,2)+'\n',{flag:'wx'});return path;}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2),allowed=new Set(['--origin','--version','--output','--timeout-ms']);
  for(let i=0;i<args.length;i++){if(args[i]==='--maintenance')continue;if(!allowed.has(args[i])||!args[i+1]||args[i+1].startsWith('--'))throw new Error('用法：node scripts/check-release-public.mjs [--origin https://实际域名] [--version 0.2.30] [--output 新报告路径] [--maintenance]');i++;}
  const arg=(flag,fallback)=>args.includes(flag)?args[args.indexOf(flag)+1]:fallback;
  const pkg=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'));
  const endpoint=await readFile(resolve(root,'harmony/entry/src/main/ets/network/ServiceEndpoint.ets'),'utf8').catch(()=>''),origin=arg('--origin',/origin: string = '([^']+)'/.exec(endpoint)?.[1]||'');
  const timeoutMs=Number(arg('--timeout-ms',8000));if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>60000)throw new Error('timeout-ms须为100至60000的整数');
  const report=await probePublicRelease({origin,version:arg('--version',pkg.version),maintenance:args.includes('--maintenance'),timeoutMs});
  const path=resolve(arg('--output',resolve(root,'artifacts/release/public-check-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json')));
  await writePublicReport(report,path);console.log(JSON.stringify({report:path,...report}));if(!report.passed)process.exitCode=1;
}
