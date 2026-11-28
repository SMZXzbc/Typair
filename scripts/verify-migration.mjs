import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

const backupPath = process.argv[2] && resolve(process.argv[2]);
const currentPath = resolve(process.env.DATA_DIR || 'data', 'chat-ing.sqlite');
if (!backupPath || !existsSync(backupPath)) throw new Error('请传入迁移前的 SQLite 备份路径。');
if (backupPath === currentPath) throw new Error('不能把当前数据库与自己比较。');
const prior = new DatabaseSync(backupPath, { readOnly: true });
const current = new DatabaseSync(currentPath, { readOnly: true });
const result = [];
try {
  for (const table of ['users', 'sessions', 'friendships', 'friend_requests', 'conversations', 'members', 'messages']) {
    const columns = prior.prepare(`PRAGMA table_info(${table})`).all();
    const keys = columns.filter(c => c.pk).sort((a, b) => a.pk - b.pk).map(c => c.name);
    const quote = name => `"${name.replaceAll('"', '""')}"`;
    const rows = prior.prepare(`SELECT * FROM ${table}`).all();
    let changed = 0;
    for (const row of rows) {
      const next = current.prepare(`SELECT ${columns.map(c => quote(c.name)).join(',')} FROM ${table} WHERE ${keys.map(k => `${quote(k)}=?`).join(' AND ')}`).get(...keys.map(k => row[k]));
      if (!next || columns.some(c => row[c.name] !== next[c.name])) changed++;
    }
    result.push({ table, previousRows: rows.length, currentRows: current.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, changedOrMissing: changed });
  }
  const passed = result.every(r => r.changedOrMissing === 0);
  console.log(JSON.stringify({ passed, checkedAt: new Date().toISOString(), checks: result }, null, 2));
  if (!passed) process.exitCode = 1;
} finally { prior.close(); current.close(); }
