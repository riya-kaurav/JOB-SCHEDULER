import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';
import { jobQueue, enqueueJob } from '../../src/services/queue.service.js';

let app;
const tenant = async (n) => {
  const user = { email: `${n}${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: n });
  return (await pool.query('SELECT tenant_id FROM users WHERE email = $1', [user.email])).rows[0].tenant_id;
};
const add = async (t, priority) => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (tenant_id, name, type, status, priority)
     VALUES ($1, 'f', 'email', 'PENDING', $2) RETURNING *`, [t, priority]);
  await enqueueJob(rows[0]);
  return (await jobQueue.getJob(rows[0].id)).opts.priority;
};
beforeAll(async () => { app = buildApp({ testMode: true }); await app.ready(); });
afterAll(async () => { await jobQueue.obliterate({ force: true }); await app.close(); });

test("a new tenant goes ahead of another tenant's backlog", async () => {
  const big = await tenant('big');
  const small = await tenant('small');
  let last;
  for (let i = 0; i < 10; i++) last = await add(big, 1);
  expect(await add(small, 2)).toBeLessThan(last);
});
