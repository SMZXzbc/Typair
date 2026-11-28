import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {backupManifest,pruneManagedBackups} from '../server/backup-retention.mjs';
test('retention deletes only proven expired managed snapshots and preserves old backups and live files',async t=>{
 const base=await mkdtemp(join(tmpdir(),'typair-retention-')),root=join(base,'backups');await mkdir(root);
 t.after(async()=>{const checked=resolve(base);assert.ok(checked.startsWith(resolve(tmpdir())+sep));await rm(checked,{recursive:true,force:true});});
 const now=Date.now(),old=backupManifest(new Date(now-31*86400_000)),fresh=backupManifest(new Date(now-86400_000));
 for(const[name,meta]of[['before-typair-2026-01-01T00-00-00-000Z',old],['before-typair-2026-10-18T00-00-00-000Z',fresh],['before-typair-2026-01-02T00-00-00-000Z',{createdAt:old.createdAt}],['before-typair-2026-01-03T00-00-00-000Z',{...old,expiresAt:'2000-01-01'}]]){await mkdir(join(root,name));await writeFile(join(root,name,'backup-info.json'),JSON.stringify(meta));await writeFile(join(root,name,'chat-ing.sqlite'),'fixture');}
 await writeFile(join(root,'live.sqlite'),'never delete');
 const preview=await pruneManagedBackups(root,{now,dryRun:true});assert.equal(preview.expired,1);assert.equal(preview.deleted,0);
 assert.equal((await pruneManagedBackups(root,{now})).deleted,1);
 assert.equal(await readFile(join(root,'live.sqlite'),'utf8'),'never delete');
 assert.equal(await readFile(join(root,'before-typair-2026-01-02T00-00-00-000Z/chat-ing.sqlite'),'utf8'),'fixture');
 assert.equal((await pruneManagedBackups(root,{now})).deleted,0);
});
