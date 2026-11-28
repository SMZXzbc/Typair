// Shared profile and read-receipt tables retain their storage names for existing installations.
// Retired activity tables in existing databases are left untouched and are never queried.
export async function migrateProfiles(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS social_profiles(user_id TEXT PRIMARY KEY REFERENCES users(id),data TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS social_media(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id),purpose TEXT NOT NULL,mime TEXT NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,size INTEGER NOT NULL,bytes BLOB NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS social_reads(conversation_id TEXT NOT NULL REFERENCES conversations(id),user_id TEXT NOT NULL REFERENCES users(id),last_seq INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(conversation_id,user_id));`);
  if(!db.prepare('PRAGMA table_info(messages)').all().some(column=>column.name==='reference_json'))db.exec("ALTER TABLE messages ADD COLUMN reference_json TEXT NOT NULL DEFAULT ''");
  return {backedUp:false};
}
