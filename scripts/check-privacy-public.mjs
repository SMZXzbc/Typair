import {lookup} from 'node:dns/promises';
import {writeFile} from 'node:fs/promises';
const checkedAt=new Date().toISOString(),origin='https://api.typair.example',results=[];
let dns;try{dns=(await lookup('api.typair.example',{all:true})).map(item=>item.address);}catch(error){dns={error:error.code||'DNS_FAILED'};}
for(const path of ['/health','/legal/privacy.html','/legal/terms.html','/legal/minors.html','/legal/third-parties.html','/legal/support.html']){
 try{
  const response=await fetch(origin+path,{signal:AbortSignal.timeout(6000)}),body=await response.text();
  let version;if(path==='/health'){try{version=JSON.parse(body).data?.version;}catch{}}
  results.push({path,status:response.status,ok:response.ok,version,expectedContent:path==='/health'?body.includes('"ok":true'):body.includes('2026-10-18.1'),filingBlock:/Non-compliance ICP|未备案|备案阻断/.test(body)});
 }catch(error){results.push({path,ok:false,error:error.cause?.code||error.code||error.name});}
}
try{const response=await fetch('http://api.typair.example/health',{signal:AbortSignal.timeout(6000),redirect:'manual'}),body=await response.text();results.push({path:'http:/health',status:response.status,ok:false,filingBlock:/Non-compliance ICP|未备案|备案阻断/.test(body)});}catch(error){results.push({path:'http:/health',ok:false,error:error.cause?.code||error.code||error.name});}
const report={checkedAt,origin,dns,passed:results.slice(0,6).every(item=>item.ok&&item.expectedContent),results};
await writeFile('artifacts/privacy-release/20261018/public-check.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
