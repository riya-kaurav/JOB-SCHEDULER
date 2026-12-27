import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';

let app, token, jobId;
const get = (url) => request(app.server).get(url).set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `run${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Run Org' });
  token = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status, tenant_id)
     SELECT 'busy', 'email', 'RUNNING', tenant_id FROM users WHERE email = $1 RETURNING id`,
    [user.email]
  );
  jobId = rows[0].id;
});
afterAll(async () => { await app.close(); });

test.each([
  ['get by id', () => `/api/v1/jobs/${jobId}`],
  ['list', () => '/api/v1/jobs'],
  ['filter', () => '/api/v1/jobs?status=RUNNING'],
])('RUNNING job: %s -> 200', async (_name, url) => {
  expect((await get(url())).status).toBe(200);
});
