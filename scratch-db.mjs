import Database from 'better-sqlite3';
import { readdirSync } from 'fs';

const dbFiles = readdirSync('server/database').filter(f => f.endsWith('.db'));
console.log('DB files:', dbFiles.join(', '));

for (const file of dbFiles) {
  const db = new Database(`server/database/${file}`);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t=>t.name);
  console.log(`\n${file} tables:`, tables.join(', '));
  if (tables.includes('users')) {
    const users = db.prepare('SELECT id, username, role FROM users LIMIT 5').all();
    console.log('users:', JSON.stringify(users));
  }
  db.close();
}
