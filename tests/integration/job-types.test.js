import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';
import { jobQueue } from '../../src/services/queue.service.js';

let app;
let token;

const createJob = (type) => request(app.server)
  .post('/api/v1/jobs')
  .set('Authorization', `Bearer ${token}`)
  .send({ name: 'x', type, payload: {} });

beforeAll(async () => {
  app = buildApp();
  await app.ready();
  await pool.query('TRUNCATE tenants, users, api_keys, jobs, job_executions CASCADE');
  const creds = { email: 'types@example.com', password: 'password123' };
  await request(app.server).post('/api/v1/auth/register')
    .send({ tenantName: 'Types Org', ...creds });
  const res = await request(app.server).post('/api/v1/auth/login').send(creds);
  token = res.body.accessToken;
});

afterAll(async () => { await app.close(); });

test('unknown job type is rejected with 400', async () => {
  const res = await createJob('nope');
  expect(res.status).toBe(400);
  expect(res.body.errors[0].path).toEqual(['type']);
});

test('queued job carries its tenant id', async () => {
  const res = await createJob('email');
  const { rows } = await pool.query('SELECT tenant_id FROM jobs WHERE id = $1', [res.body.data.id]);
  const queued = await jobQueue.getJob(res.body.data.id);
  expect(queued.data.tenantId).toBe(rows[0].tenant_id);
});

test('unknown schedule job type is rejected with 400', async () => {
  const res = await request(app.server)
    .post('/api/v1/schedules')
    .set('Authorization', `Bearer ${token}`)
    .send({ job_type: 'nope', cron_expr: '0 9 * * 1' });
  expect(res.status).toBe(400);
});
