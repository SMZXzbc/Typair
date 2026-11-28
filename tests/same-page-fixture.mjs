import assert from 'node:assert/strict';
import { createApp } from '../server/app.mjs';
export const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
export async function samePageFixture(t, options={}) {
  let time=Date.now();
  const app=await createApp({dbPath:':memory:',samePageNow:()=>time,...options});
  const {port}=await app.listen(0,'127.0.0.1'),origin=`http://127.0.0.1:${port}`,streams=[];
  t.after(async()=>{streams.forEach(item=>item.abort());await app.close();});
  async function api(path,account,body,status=200,headers={}) {
    const response=await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',headers:{...(account?{Authorization:'Bearer '+account.token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
    const value=await response.json();assert.equal(response.status,status,`${path}: ${JSON.stringify(value)}`);return value.data||value.error;
  }
  const accounts=[];for(const username of ['same_alpha','same_bravo','same_outside'])accounts.push(await api('/auth/register',null,{username,password:'password123',nickname:username},201));
  const [a,b,c]=accounts,request=await api('/friends/requests',a,{userId:b.user.id});
  await api(`/friends/requests/${request.id}/accept`,b,{});
  const conversation=await api('/conversations/friend',a,{userId:b.user.id});
  async function stream(account,clientId) {
    const controller=new AbortController();streams.push(controller);
    const response=await fetch(origin+'/api/events?clientId='+clientId,{headers:{Authorization:'Bearer '+account.token},signal:controller.signal});
    const events=[];let buffer='';const decoder=new TextDecoder();
    (async()=>{try{for await(const chunk of response.body){buffer+=decoder.decode(chunk,{stream:true});let index;while((index=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,index);buffer=buffer.slice(index+2);const data=frame.split('\n').find(line=>line.startsWith('data: '));if(data)events.push(JSON.parse(data.slice(6)));}}}catch{}})();
    async function wait(type,check=()=>true,after=0){for(let i=0;i<150;i++){const found=events.slice(after).find(item=>item.type===type&&check(item.data));if(found)return found.data;await delay(10);}assert.fail('Missing '+type);}
    await wait('connected');return{events,wait};
  }
  const presence=(account,clientId,view='live',revision=Date.now(),id=conversation.id)=>api('/presence',account,{clientId,conversationId:id,view,revision});
  return {app,origin,api,a,b,c,conversation,stream,presence,advance:ms=>{time+=ms;}};
}
