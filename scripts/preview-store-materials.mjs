import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
const root=resolve('artifacts/privacy-release/20261018/materials');
const mime={'.html':'text/html; charset=utf-8','.txt':'text/plain; charset=utf-8','.csv':'text/csv; charset=utf-8','.png':'image/png','.svg':'image/svg+xml'};
http.createServer(async(request,response)=>{
 try{
  const path=decodeURIComponent(new URL(request.url,'http://localhost').pathname);
  const file=resolve(root,'.'+(path==='/'?'/index.html':path));
  if(!file.startsWith(root+sep)||!mime[extname(file)]){response.writeHead(404).end();return;}
  const content=await readFile(file);response.writeHead(200,{'Content-Type':mime[extname(file)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(content);
 }catch{response.writeHead(404).end();}
}).listen(4319,'127.0.0.1',()=>console.log('Typair materials preview: http://127.0.0.1:4319/'));
