import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';

let app, admin, member, jobId;
const retry = (token) => request(app.server)
  .post(`/api/v1/jobs/${jobId}/retry`).set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `retry${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Retry Org' });
  admin = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;
  const { userId, tenantId } = app.jwt.decode(admin);
  member = app.jwt.sign({ userId, tenantId, role: 'MEMBER', type: 'access' });
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status, scheduled_at, tenant_id)
     VALUES ('dead', 'email', 'DEAD', '2030-01-01', $1) RETURNING id`,
    [tenantId]
  );
  jobId = rows[0].id;
});
afterAll(async () => { await app.close(); });

test('member cannot retry', async () => {
  expect((await retry(member)).status).toBe(403);
});
test('admin can retry', async () => {
  await pool.query(`UPDATE jobs SET status = 'DEAD' WHERE id = $1`, [jobId]);
  expect((await retry(admin)).status).toBe(200);
});

test('parallel retries: only one succeeds', async () => {
  await pool.query(`UPDATE jobs SET status = 'DEAD' WHERE id = $1`, [jobId]);
  const lock = await pool.connect();
  let pending;
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT 1 FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
    pending = Promise.all(Array.from({ length: 5 }, () => retry(admin)));
    await new Promise((resolve) => globalThis.setTimeout(resolve, 500));
  } finally {
    await lock.query('COMMIT');
    lock.release();
  }
  const statuses = (await pending).map((r) => r.status).sort();
  expect(statuses).toEqual([200, 400, 400, 400, 400]);
});
