import { backup } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Additive v3 chat migration. Back up a populated database including its WAL. */
export async function migrateChat(db, dbPath, { backupAlreadyMade = false } = {}) {
  const migrated = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chat_meta'").get();
  if (!migrated && !backupAlreadyMade && dbPath !== ':memory:' && db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) {
    const folder = join(dirname(dbPath), 'backups');
    await mkdir(folder, { recursive: true });
    await backup(db, join(folder, `pre-chat-v3-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`));
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS chat_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS chat_media(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL REFERENCES conversations(id),owner_id TEXT NOT NULL REFERENCES users(id),message_id TEXT REFERENCES messages(id),kind TEXT NOT NULL CHECK(kind IN ('image','voice')),mime TEXT NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,duration_ms INTEGER NOT NULL,size INTEGER NOT NULL,bytes BLOB NOT NULL,created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS chat_media_message ON chat_media(message_id);
      CREATE INDEX IF NOT EXISTS chat_media_pending ON chat_media(owner_id,message_id,created_at);
      CREATE TABLE IF NOT EXISTS chat_sticker_interactions(message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id),action TEXT NOT NULL CHECK(action IN ('arrive','catch','return')),client_key TEXT NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(message_id,user_id,action),UNIQUE(user_id,client_key));
      CREATE TABLE IF NOT EXISTS chat_reactions(message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id),emoji TEXT NOT NULL,PRIMARY KEY(message_id,user_id));
      CREATE TABLE IF NOT EXISTS chat_expressions(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL REFERENCES conversations(id),owner_id TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('emoji','sticker')),value TEXT NOT NULL,label TEXT NOT NULL,client_key TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(owner_id,client_key));
      CREATE INDEX IF NOT EXISTS chat_expressions_conversation ON chat_expressions(conversation_id,created_at);
      CREATE TABLE IF NOT EXISTS chat_codewords(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL REFERENCES conversations(id),owner_id TEXT NOT NULL REFERENCES users(id),phrase TEXT NOT NULL,effect TEXT NOT NULL CHECK(effect IN ('moon','stars','hug')),client_key TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(owner_id,client_key),UNIQUE(conversation_id,phrase));
      CREATE TABLE IF NOT EXISTS chat_codeword_acceptances(codeword_id TEXT NOT NULL REFERENCES chat_codewords(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id),PRIMARY KEY(codeword_id,user_id));
      CREATE TABLE IF NOT EXISTS chat_preferences(user_id TEXT PRIMARY KEY REFERENCES users(id),data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS chat_mutations(user_id TEXT NOT NULL REFERENCES users(id),operation TEXT NOT NULL,client_key TEXT NOT NULL,entity_id TEXT NOT NULL,PRIMARY KEY(user_id,operation,client_key));
      INSERT OR IGNORE INTO chat_meta(key,value) VALUES('schema','3');
    `);
    const columns = db.prepare('PRAGMA table_info(messages)').all();
    if (!columns.some(c => c.name === 'content_json')) db.exec("ALTER TABLE messages ADD COLUMN content_json TEXT NOT NULL DEFAULT ''");
    if (!columns.some(c => c.name === 'effect')) db.exec("ALTER TABLE messages ADD COLUMN effect TEXT");
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
