import { test, expect, afterAll } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';
import pool from '../../src/db/index.js';

const name = `migrate_${Date.now()}`;
const url = new URL(process.env.DATABASE_URL);
url.pathname = `/${name}`;
const migrate = () => promisify(execFile)('node', ['src/db/migrate.js'],
  { env: { ...process.env, DATABASE_URL: url.href } });
const sql = async (q) => {
  const c = new pg.Client({ connectionString: url.href });
  await c.connect();
  try { return await c.query(q); } finally { await c.end(); }
};
const count = async () => (await sql('SELECT COUNT(*)::int AS n FROM schema_migrations')).rows[0].n;
afterAll(async () => { await pool.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); });

test('two runners at once, then a third run', async () => {
  await pool.query(`CREATE DATABASE ${name}`);
  await Promise.all([migrate(), migrate()]);
  await migrate();
  expect(await count()).toBe(10);
}, 30000);
test('adopts a database with tables but no records', async () => {
  await sql('DROP TABLE schema_migrations');
  await migrate();
  expect(await count()).toBe(10);
}, 30000);
