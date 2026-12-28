import request from 'supertest';
import { test, expect, vi, beforeAll, afterAll } from 'vitest';
import { Worker } from 'bullmq';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';
import redis from '../../src/cache/redis.js';
import { handlers } from '../../src/worker/handlers/index.js';
import { processJob, handleFailed } from '../../src/worker/processor.js';
import { jobQueue, enqueueJob } from '../../src/services/queue.service.js';

let app, token, jobId, worker, connection;
const realEmail = handlers.email;
const runs = [];

const status = async () =>
  (await pool.query('SELECT status FROM jobs WHERE id = $1', [jobId])).rows[0].status;
const waitForStatus = (wanted) =>
  vi.waitFor(async () => expect(await status()).toBe(wanted), { timeout: 15000, interval: 100 });
const executions = async () =>
  (await pool.query('SELECT status FROM job_executions WHERE job_id = $1', [jobId]))
    .rows.map((r) => r.status).sort();

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  await jobQueue.obliterate({ force: true });

  const user = { email: `dead${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Dead Org' });
  token = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;

  handlers.email = async () => { runs.push(Date.now()); throw new Error('boom'); };
  connection = redis.duplicate({ maxRetriesPerRequest: null });
  worker = new Worker('jobs', processJob, { connection });
  worker.on('failed', handleFailed);
});

afterAll(async () => {
  handlers.email = realEmail;
  await worker.close();
  await connection.quit();
  await app.close();
});

test('a failing job runs 3 times with backoff, then goes DEAD', async () => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (tenant_id, name, type, status, priority)
     VALUES ($1, 'x', 'email', 'PENDING', 2) RETURNING *`,
    [app.jwt.decode(token).tenantId]);
  jobId = rows[0].id;
  await enqueueJob(rows[0]);

  await waitForStatus('DEAD');
  expect(runs).toHaveLength(3);
  expect(runs[1] - runs[0]).toBeGreaterThanOrEqual(1900);
  expect(runs[2] - runs[1]).toBeGreaterThanOrEqual(3900);
  expect(await executions()).toEqual(['failed', 'failed', 'failed']);
}, 30000);

test('retrying a DEAD job runs it again to COMPLETED', async () => {
  handlers.email = async () => {};
  const res = await request(app.server)
    .post(`/api/v1/jobs/${jobId}/retry`).set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(200);

  await waitForStatus('COMPLETED');
  expect(await executions()).toEqual(['failed', 'failed', 'failed', 'success']);
}, 30000);
