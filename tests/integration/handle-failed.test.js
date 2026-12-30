import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';
import { handleFailed } from '../../src/worker/processor.js';

let app, tenantId;

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `hf${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'HF Org' });
  const res = await request(app.server).post('/api/v1/auth/login').send(user);
  tenantId = app.jwt.decode(res.body.accessToken).tenantId;
});
afterAll(async () => { await app.close(); });

async function finalFailure(status, lockedFor = null) {
  const { rows } = await pool.query(
    `INSERT INTO jobs (tenant_id, name, type, status, priority, lock_token, locked_until)
     VALUES ($1, 'x', 'email', $2, 2,
       CASE WHEN $3::int IS NULL THEN NULL ELSE gen_random_uuid() END,
       NOW() + $3::int * INTERVAL '1 second') RETURNING id`,
    [tenantId, status, lockedFor]);
  const id = rows[0].id;
  await handleFailed({ data: { dbJobId: id }, attemptsMade: 3, opts: { attempts: 3 } }, new Error('late'));
  return (await pool.query('SELECT status FROM jobs WHERE id = $1', [id])).rows[0].status;
}

test('does not kill a job another worker is running', async () => {
  expect(await finalFailure('RUNNING', 30)).toBe('RUNNING');
});
test.each(['COMPLETED', 'CANCELLED'])('does not overwrite %s', async (s) => {
  expect(await finalFailure(s)).toBe(s);
});
test('still marks a FAILED job DEAD', async () => {
  expect(await finalFailure('FAILED')).toBe('DEAD');
});
test('marks RUNNING with an expired lease DEAD', async () => {
  expect(await finalFailure('RUNNING', -30)).toBe('DEAD');
});
test('a late failed event does not kill a retried (PENDING) job', async () => {
  expect(await finalFailure('PENDING')).toBe('PENDING');
});
