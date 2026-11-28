import test from 'node:test';
import assert from 'node:assert/strict';
import {deploymentConfig} from '../server/deployment.mjs';
import {serviceConfiguration} from '../scripts/configure-service.mjs';
import {createApp} from '../server/app.mjs';

test('production requires explicit HTTPS origin, and native production forbids dev endpoints',()=>{
  assert.throws(()=>deploymentConfig({NODE_ENV:'production'}));
  for(const value of ['http://chat.example.com','https://user:pass@chat.example.com','https://chat.example.com/path'])assert.throws(()=>deploymentConfig({PUBLIC_ORIGIN:value}));
  for(const value of ['http://chat.example.com','https://chat.example.com','https://10.0.0.2'])assert.throws(()=>serviceConfiguration(value,true));
  const config=serviceConfiguration('https://chat.typair.cn',true);assert.equal(config.origin,'https://chat.typair.cn');assert.equal(JSON.stringify(config.network).includes('true'),false);
  const security=config.network['network-security-config'];
  assert.deepEqual(security['base-config']['trust-anchors'],[{certificates:'/etc/security/certificates'}]);
  assert.deepEqual(security['domain-config'],[{domains:[{name:'chat.typair.cn','include-subdomains':false}],cleartextTrafficPermitted:false}]);
  assert.equal(serviceConfiguration('http://10.21.168.31:4317',false).production,false);
});

test('production HTTP backend rejects bypass and foreign origins; trusted proxy preserves SSE and media auth',async t=>{
  const app=await createApp({dbPath:':memory:',env:{NODE_ENV:'production',PUBLIC_ORIGIN:'https://chat.typair.cn',TRUST_PROXY:'1'}});
  const {port}=await app.listen(0,'127.0.0.1'),base=`http://127.0.0.1:${port}`;t.after(()=>app.close());
  assert.equal((await fetch(base+'/health')).status,200);
  assert.equal((await fetch(base+'/api/health')).status,426);
  assert.equal((await fetch(base+'/api/health',{headers:{'x-forwarded-proto':'https',origin:'https://evil.invalid'}})).status,403);
  const response=await fetch(base+'/api/health',{headers:{'x-forwarded-proto':'https',origin:'https://chat.typair.cn'}});
  assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),'https://chat.typair.cn');
  assert.equal((await fetch(base+'/api/same-page',{headers:{'x-forwarded-proto':'https'}})).status,401);
});
