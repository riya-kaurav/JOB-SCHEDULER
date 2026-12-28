import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';
import { handlers } from '../../src/worker/handlers/index.js';
import { processJob } from '../../src/worker/processor.js';

let app, tenantId;
const realEmail = handlers.email;

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `fa${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'FA Org' });
  const res = await request(app.server).post('/api/v1/auth/login').send(user);
  tenantId = app.jwt.decode(res.body.accessToken).tenantId;
  handlers.email = async () => { throw new Error('boom'); };
});
afterAll(async () => { handlers.email = realEmail; await app.close(); });

async function runOnce(type, attemptsMade) {
  const { rows } = await pool.query(
    `INSERT INTO jobs (tenant_id, name, type, status, priority)
     VALUES ($1, 'x', $2, 'PENDING', 2) RETURNING id`, [tenantId, type]);
  const id = rows[0].id;
  await processJob({ name: type, data: { dbJobId: id }, attemptsMade, opts: { attempts: 3 } })
    .catch(() => {});
  return (await pool.query('SELECT status FROM jobs WHERE id = $1', [id])).rows[0].status;
}

test('earlier attempt stays FAILED', async () => {
  expect(await runOnce('email', 0)).toBe('FAILED');
});
test('last attempt is DEAD without handleFailed', async () => {
  expect(await runOnce('email', 2)).toBe('DEAD');
});
test('unrecoverable error is DEAD on the first attempt', async () => {
  expect(await runOnce('nope', 0)).toBe('DEAD');
});
