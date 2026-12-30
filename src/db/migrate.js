import 'dotenv/config';
import fs from 'node:fs';
import { URL } from 'node:url';
import pg from 'pg';

const dir = new URL('./migrations/', import.meta.url);
const BASELINE = 6; // 001-006 cannot run twice
const record = 'INSERT INTO schema_migrations (name) SELECT unnest($1::text[])';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  // one runner at a time; the lock is released when the connection closes
  await client.query("SELECT pg_advisory_lock(hashtext('migrations'))");
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations
    (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT NOW())`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await client.query('SELECT name FROM schema_migrations');
  const done = new Set(rows.map((r) => r.name));
  const old = await client.query("SELECT to_regclass('public.jobs') AS t");
  if (done.size === 0 && old.rows[0].t) {
    const base = files.slice(0, BASELINE);
    await client.query(record, [base]);
    base.forEach((f) => done.add(f));
  }
  for (const file of files.filter((f) => !done.has(f))) {
    console.log(`Running migration: ${file}`);
    await client.query('BEGIN');
    await client.query(fs.readFileSync(new URL(file, dir), 'utf8'));
    await client.query(record, [[file]]);
    await client.query('COMMIT');
  }
  console.log('All migrations complete');
} finally {
  await client.end();
}
