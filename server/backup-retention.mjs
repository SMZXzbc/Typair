import {readdir,readFile,realpath,lstat,rm} from 'node:fs/promises';
import {resolve,join,sep} from 'node:path';
export const BACKUP_DAYS=30;
const milliseconds=BACKUP_DAYS*86400_000;
const samePath=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
export function backupManifest(createdAt=new Date()){
  return {schema:2,scope:'typair-managed-backup',createdAt:createdAt.toISOString(),expiresAt:new Date(createdAt.getTime()+milliseconds).toISOString(),retentionDays:BACKUP_DAYS};
}
// Only new, explicitly managed snapshots can expire. Never infer ownership
// from an old directory name, follow a junction, or delete the backup root.
export async function pruneManagedBackups(directory,{now=Date.now(),dryRun=false}={}){
  const base=resolve(directory),result={expired:0,deleted:0,legacy:0};
  let entries;
  try{if((await lstat(base)).isSymbolicLink()||!samePath(await realpath(base),base))return result;entries=await readdir(base,{withFileTypes:true});}
  catch(error){if(error.code==='ENOENT')return result;throw error;}
  for(const entry of entries){
    if(!entry.isDirectory()||entry.isSymbolicLink()||!/^before-typair-\d{4}-\d\d-\d\dT[\dTZ-]+$/.test(entry.name))continue;
    const target=resolve(join(base,entry.name));
    if(target===base||!target.startsWith(base+sep)||!samePath(await realpath(target),target))continue;
    let meta;try{meta=JSON.parse(await readFile(join(target,'backup-info.json'),'utf8'));}catch{result.legacy++;continue;}
    if(meta.schema!==2||meta.scope!=='typair-managed-backup'){result.legacy++;continue;}
    const created=Date.parse(meta.createdAt),expires=Date.parse(meta.expiresAt);
    if(!Number.isFinite(created)||!Number.isFinite(expires)||expires-created!==milliseconds||meta.retentionDays!==BACKUP_DAYS||expires>now)continue;
    result.expired++;
    if(!dryRun){
      const check=await lstat(target);if(!check.isDirectory()||check.isSymbolicLink()||!samePath(await realpath(target),target))continue;
      await rm(target,{recursive:true,force:false});result.deleted++;
    }
  }
  return result;
}
export function startBackupRetention(directory){
  const run=()=>pruneManagedBackups(directory).catch(()=>{console.error('[typair] backup retention check failed');});
  void run();const timer=setInterval(run,86400_000);timer.unref();return()=>clearInterval(timer);
}
