import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_HOSTS } from './seed-hosts.js';
import { HAS_MARKS } from '../src/data/features.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const storageDir = process.env.STORAGE_DIR || path.join(root, 'storage');
mkdirSync(storageDir, { recursive: true });

export const db = new DatabaseSync(path.join(storageDir, 'freehosts.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS hosts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    features TEXT NOT NULL DEFAULT '[]',
    free_ram TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    warning TEXT NOT NULL DEFAULT '',
    archive_url TEXT NOT NULL DEFAULT '',
    featured INTEGER NOT NULL DEFAULT 0,
    added_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    features TEXT NOT NULL DEFAULT '[]',
    free_ram TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    contact TEXT NOT NULL DEFAULT '',
    is_owner INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
    host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL,
    review_note TEXT NOT NULL DEFAULT '',
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS requests_status ON requests(status, created_at);
`);

export const now = () => new Date().toISOString();

export function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Load the starting host list the first time the server runs.
if (db.prepare('SELECT COUNT(*) AS n FROM hosts').get().n === 0) {
  const insert = db.prepare(`
    INSERT INTO hosts (name, url, features, note, warning, archive_url, featured, added_at, created_at, updated_at)
    VALUES ($name, $url, $features, $note, $warning, $archive, $featured, $added, $ts, $ts)
  `);
  const ts = now();
  transaction(() => {
    for (const h of SEED_HOSTS) {
      insert.run({
        name: h.name,
        url: h.url,
        features: JSON.stringify(h.features),
        note: h.note || '',
        warning: h.warning || '',
        archive: h.archive || '',
        featured: h.featured ? 1 : 0,
        added: h.added || null,
        ts,
      });
    }
  });
  console.log(`Loaded ${SEED_HOSTS.length} starting hosts into the database.`);
}

// Schema changes, each run once. PRAGMA user_version records how many have run.
const MIGRATIONS = [
  // 1: free-tier storage and CPU columns.
  () => {
    for (const table of ['hosts', 'requests']) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN free_storage TEXT NOT NULL DEFAULT ''`);
      db.exec(`ALTER TABLE ${table} ADD COLUMN free_cpu TEXT NOT NULL DEFAULT ''`);
    }
  },
  // 2: fill in researched free-tier specs, only where a field is still blank (admin edits win).
  () => {
    const fill = db.prepare(`
      UPDATE hosts SET
        free_ram = CASE WHEN free_ram = '' THEN $ram ELSE free_ram END,
        free_storage = CASE WHEN free_storage = '' THEN $storage ELSE free_storage END,
        free_cpu = CASE WHEN free_cpu = '' THEN $cpu ELSE free_cpu END
      WHERE name = $name
    `);
    for (const h of SEED_HOSTS) {
      fill.run({ name: h.name, ram: h.freeRam || '', storage: h.freeStorage || '', cpu: h.freeCpu || '' });
    }
  },
  // 3: edit requests point at the host they want changed.
  () => {
    db.exec('ALTER TABLE requests ADD COLUMN target_host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL');
  },
  // 4: the marker picked for each feature (green tick, red cross, paid only, ...). Empty = worked out from features.
  () => {
    db.exec(`ALTER TABLE hosts ADD COLUMN marks TEXT NOT NULL DEFAULT '{}'`);
    db.exec(`ALTER TABLE requests ADD COLUMN marks TEXT NOT NULL DEFAULT '{}'`);
  },
  // 5: researched markers for the new columns (mainly Pumpkin, no account, free backups),
  // only where a host has no marker for that column yet.
  () => {
    const get = db.prepare('SELECT id, features, marks FROM hosts WHERE name = ?');
    const set = db.prepare('UPDATE hosts SET features = ?, marks = ? WHERE id = ?');
    for (const h of SEED_HOSTS) {
      const row = get.get(h.name);
      if (!row || !h.marks) continue;
      const marks = JSON.parse(row.marks || '{}');
      let features = JSON.parse(row.features || '[]');
      for (const [key, mark] of Object.entries(h.marks)) {
        if (marks[key]) continue;
        marks[key] = mark;
        features = features.filter((k) => k !== key);
        if (HAS_MARKS.includes(mark)) features.push(key);
      }
      set.run(JSON.stringify(features), JSON.stringify(marks), row.id);
    }
  },
];

const version = db.prepare('PRAGMA user_version').get().user_version;
for (let v = version; v < MIGRATIONS.length; v++) {
  transaction(() => {
    MIGRATIONS[v]();
    db.exec(`PRAGMA user_version = ${v + 1}`);
  });
}
