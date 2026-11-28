import {readFile,writeFile,mkdir,copyFile,readdir,lstat,realpath} from 'node:fs/promises';
import {resolve,dirname,join,relative,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const directFiles=['package.json','package-lock.json','.dockerignore',
  'deploy/Dockerfile','deploy/Caddyfile','deploy/compose.yaml','deploy/compose.push.yaml','deploy/release-production.sh',
  'scripts/backup-data.mjs','scripts/check-release-public.mjs','scripts/configure-service.mjs','scripts/configure-release-info.mjs','scripts/verify-release-readiness.mjs','scripts/safety-admin.mjs',
  'harmony/AppScope/app.json5','harmony/entry/src/main/ets/network/ServiceEndpoint.ets','harmony/entry/src/main/ets/model/ReleaseConfig.ets',
  'harmony/entry/src/main/resources/base/profile/network_config.json','docs/PUBLIC-DEPLOYMENT.md','docs/IDENTITY-VERIFICATION.md','docs/SAFETY-OPERATIONS.md','docs/STORE-READINESS.md'];
const prohibited=/(?:^|\/)(?:\.env(?:\..*)?|secrets?|data|artifacts|node_modules|\.git|signing|uploads|backups)(?:\/|$)|(?:private[-_]?key|service[-_]account|credentials)|\.(?:p12|p7b|pem|key|sqlite(?:-wal|-shm)?|log)$/i;
export function isServerReleasePath(path){path=path.replaceAll('\\','/');return !path.startsWith('/')&&!path.split('/').includes('..')&&!prohibited.test(path)&&(directFiles.includes(path)||/^(?:server|web)\//.test(path));}
export async function collectServerReleaseFiles(directory){
  const base=await realpath(directory),files=[];
  async function add(path){
    if(!isServerReleasePath(path))throw new Error('Unexpected or sensitive release path: '+path);
    const absolute=resolve(base,path),stat=await lstat(absolute),actual=await realpath(absolute);
    if(stat.isSymbolicLink()||!actual.startsWith(base+sep))throw new Error('Refusing symlink or external release file: '+path);
    if(stat.isDirectory()){for(const entry of await readdir(absolute))await add(path+'/'+entry);}else if(stat.isFile())files.push(path);else throw new Error('Unsupported release entry: '+path);
  }
  for(const path of directFiles)await add(path);
  for(const dir of ['server','web']){for(const entry of await readdir(resolve(base,dir)))await add(dir+'/'+entry);}
  return files.sort();
}
export async function prepareServerRelease(directory,output){
  const pkg=JSON.parse(await readFile(resolve(directory,'package.json'),'utf8'));
  if(!/^\d+\.\d+\.\d+$/.test(pkg.version))throw new Error('Invalid release version');
  const files=await collectServerReleaseFiles(directory);
  await mkdir(dirname(output),{recursive:true});await mkdir(output,{recursive:false});
  const stage=join(output,'source');await mkdir(stage);
  const manifest={schema:1,preparedAt:new Date().toISOString(),version:pkg.version,scope:'Allowlisted server source; no environment files, user data, signing materials or real credentials.',files:[]};
  for(const path of files){const destination=join(stage,path);await mkdir(dirname(destination),{recursive:true});await copyFile(resolve(directory,path),destination);const bytes=await readFile(destination);manifest.files.push({path,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
  await writeFile(join(stage,'release-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  const archive=join(output,`Typair-${pkg.version}-server.tar.gz`),result=spawnSync('tar',['-czf',archive,'-C',stage,'.'],{encoding:'utf8',windowsHide:true});
  if(result.error||result.status!==0)throw new Error('Archive creation failed: '+(result.error?.message||result.stderr));
  const bytes=await readFile(archive),sha256=createHash('sha256').update(bytes).digest('hex');
  await writeFile(archive+'.sha256',sha256+'  '+relative(output,archive)+'\n');
  const report={...manifest,archive,archiveSha256:sha256,archiveBytes:bytes.length};await writeFile(join(output,'packaging-report.json'),JSON.stringify(report,null,2)+'\n');
  return {output,archive,sha256,bytes:bytes.length,files:files.length,version:pkg.version};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2);if(args.length&&!(args.length===2&&args[0]==='--output'))throw new Error('用法：node scripts/prepare-server-release.mjs [--output 新目录]');
  const output=resolve(args[1]||resolve(root,'artifacts/store-readiness/20261029/server-release-'+new Date().toISOString().replace(/[:.]/g,'-')));
  console.log(JSON.stringify(await prepareServerRelease(root,output)));
}
