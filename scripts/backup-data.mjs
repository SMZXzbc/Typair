import { DatabaseSync, backup } from 'node:sqlite';
import { mkdir, cp, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import {backupManifest} from '../server/backup-retention.mjs';

const dataDir = resolve(process.env.DATA_DIR || 'data');
const source = join(dataDir, 'chat-ing.sqlite');
if (!existsSync(source)) throw new Error('没有找到现有数据库，未创建空备份。');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = join(dataDir, 'backups', `before-typair-${stamp}`);
await mkdir(target, { recursive: true });
const db = new DatabaseSync(source, { readOnly: true });
try {
  await backup(db, join(target, 'chat-ing.sqlite'));
  const counts = {};
  for (const table of ['users', 'friendships', 'conversations', 'messages']) counts[table] = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;
  for (const folder of ['media', 'uploads']) {
    if (existsSync(join(dataDir, folder))) await cp(join(dataDir, folder), join(target, folder), { recursive: true });
  }
  await writeFile(join(target, 'backup-info.json'), JSON.stringify({ ...backupManifest(), source: 'chat-ing.sqlite', counts, method: 'SQLite online backup API; WAL consistent' }, null, 2));
  console.log(JSON.stringify({ backup: target, counts }));
} finally { db.close(); }
