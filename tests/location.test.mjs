import test from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../server/app.mjs';
import {validLocation,locationMapURL} from '../web/chat-location.js';
test('location values and outbound map URLs accept only bounded numeric coordinates',()=>{
  const point={latitude:23,longitude:113,accuracy:50,label:'我的位置'};assert.equal(validLocation(point),true);assert.match(locationMapURL(point),/^https:\/\/uri\.amap\.com\/marker\?/);
  for(const bad of [{...point,latitude:91},{...point,longitude:'113'},{...point,accuracy:-1},{...point,label:'x'.repeat(81)}]){assert.equal(validLocation(bad),false);assert.equal(locationMapURL(bad),'');}
});
test('location content preserves authorization, legacy retry semantics, validation and immutable retry keys',async t=>{
 const app=await createApp({dbPath:':memory:'}),{port}=await app.listen(0,'127.0.0.1');t.after(()=>app.close());
 async function api(path,token,body){const response=await fetch(`http://127.0.0.1:${port}/api${path}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});return {status:response.status,...await response.json()};}
 const a=(await api('/auth/register',null,{username:'location_a',nickname:'甲',password:'password123'})).data,b=(await api('/auth/register',null,{username:'location_b',nickname:'乙',password:'password123'})).data,room=(await api('/rooms',a.token,{privacyVersion:1,})).data;
 const path=`/conversations/${room.id}/messages`,point={latitude:23.1234567,longitude:113.1234567,accuracy:25.5,label:'我的位置'};
 const text={text:'旧文字重试',clientMessageId:'legacy-retry'};assert.equal((await api(path,a.token,text)).status,201);assert.equal((await api(path,a.token,text)).status,200);
 for(const location of [{...point,latitude:95},{...point,longitude:null},{...point,accuracy:-1},{...point,label:'   '}])assert.equal((await api(path,a.token,{text:'',location,clientMessageId:JSON.stringify(location)})).status,400);
 assert.equal((await api(path,a.token,{text:'',stickerId:'jelly-hug',location:point,clientMessageId:'mixed-location'})).status,400);
 const body={text:'',location:point,clientMessageId:'location-one'},first=await api(path,a.token,body),retry=await api(path,a.token,body);assert.equal(first.status,201);assert.equal(retry.status,200);assert.equal(first.data.id,retry.data.id);assert.equal(first.data.location.latitude,23.123457);
 assert.equal((await api(path,a.token,{...body,location:{...point,latitude:24}})).status,409);assert.equal((await api(path,b.token)).status,404);
});
