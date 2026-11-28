import { DatabaseSync } from 'node:sqlite';
import { realpath, lstat } from 'node:fs/promises';
import { resolve, isAbsolute, dirname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { safetyStore } from '../server/safety.mjs';

export async function runSafetyAdmin(args,write=value=>process.stdout.write(JSON.stringify(value,null,2)+'\n')){
  const values=new Map();
  for(let i=0;i<args.length;i+=2){if(!/^--[a-z-]+$/.test(args[i])||args[i+1]===undefined||args[i+1].startsWith('--')||values.has(args[i]))throw new Error('Use explicit --data-dir ABSOLUTE_PATH --operator NAME --action list|inspect|account|resolve|audit');values.set(args[i],args[i+1]);}
  const supported=['--data-dir','--operator','--action','--kind','--id','--user-id','--state','--reason','--status','--resolution'];
  if([...values.keys()].some(key=>!supported.includes(key)))throw new Error('UNKNOWN_OPTION');
  const directory=values.get('--data-dir'),actor=values.get('--operator'),action=values.get('--action');
  // Do not infer DATA_DIR, environment variables, cwd or a production database.
  if(!directory||!isAbsolute(directory)||!actor?.trim()||actor.length>100||!['list','inspect','account','resolve','audit'].includes(action))throw new Error('EXPLICIT_DATA_DIR_OPERATOR_ACTION_REQUIRED');
  const actual=await realpath(directory),file=resolve(actual,'chat-ing.sqlite');
  const info=await lstat(file);if(!info.isFile()||info.isSymbolicLink()||dirname(await realpath(file))!==actual||basename(file)!=='chat-ing.sqlite')throw new Error('EXISTING_LOCAL_DATABASE_REQUIRED');
  // Access is granted by the operating system account's file permissions. No remote management listener is started.
  const db=new DatabaseSync(file,{readOnly:['list','audit'].includes(action)});
  try{
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='safety_reports'").get())throw new Error('SAFETY_SCHEMA_NOT_INSTALLED_START_NEW_SERVER_FIRST');
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
    const kind=values.get('--kind')??'report',table=kind==='report'?'safety_reports':kind==='appeal'?'safety_appeals':null;
    if(action==='list'){
      if(!table)throw new Error('KIND_INVALID');
      // Listing reveals only routing metadata. Reading submitted text/evidence requires explicit inspection.
      const owner=kind==='report'?'reporter_id':'user_id';
      write(db.prepare(`SELECT id,${owner},status,created_at,updated_at FROM ${table} WHERE expires_at>? ORDER BY created_at DESC LIMIT 100`).all(Date.now()));
    }else if(action==='inspect'){
      if(!table||!values.get('--id'))throw new Error('KIND_AND_ID_REQUIRED');
      const row=db.prepare(`SELECT * FROM ${table} WHERE id=? AND expires_at>?`).get(values.get('--id'),Date.now());if(!row)throw new Error('CASE_NOT_FOUND');write(row);
      safetyStore(db).audit(actor,kind+'.inspect',row.id);
    }else if(action==='audit')write(db.prepare('SELECT actor,action,subject_id,detail,created_at FROM safety_audit WHERE expires_at>? ORDER BY created_at DESC LIMIT 100').all(Date.now()));
    else {
      const store=safetyStore(db);
      if(action==='account')write(store.setAccount(values.get('--user-id'),values.get('--state'),values.get('--reason'),actor));
      if(action==='resolve'){store.resolve(kind,values.get('--id'),values.get('--status'),values.get('--resolution'),actor);write({ok:true});}
    }
  }finally{db.close();}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  runSafetyAdmin(process.argv.slice(2)).catch(error=>{process.stderr.write(`安全运营命令失败：${error.code??error.message}\n`);process.exitCode=1;});
}
