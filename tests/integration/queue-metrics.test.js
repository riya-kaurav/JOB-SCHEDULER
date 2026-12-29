import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';
import { jobQueue } from '../../src/services/queue.service.js';
import { processJob } from '../../src/worker/processor.js';

let app, id;
const metrics = async () => (await request(app.server).get('/metrics')
  .set('Authorization', 'Bearer test-metrics-token')).body;

beforeAll(async () => {
  process.env.METRICS_TOKEN = 'test-metrics-token';
  app = buildApp({ testMode: true });
  await app.ready();
  id = (await pool.query(
    "INSERT INTO jobs (name, type, status) VALUES ('m', 'email', 'PENDING') RETURNING id")).rows[0].id;
});
afterAll(async () => { await app.close(); });

test('queue depth counts prioritized jobs', async () => {
  await jobQueue.obliterate({ force: true });
  await jobQueue.add('email', {}, { priority: 5 });
  expect((await metrics()).queue.waiting).toBe(1);
  await jobQueue.obliterate({ force: true });
});
test('first attempt records queue wait', async () => {
  await processJob({ name: 'email', data: { dbJobId: id }, attemptsMade: 0,
    timestamp: Date.now() - 5000, opts: { attempts: 3 } });
  const { rows } = await pool.query('SELECT wait_ms FROM job_executions WHERE job_id = $1', [id]);
  expect(rows[0].wait_ms).toBeGreaterThanOrEqual(5000);
});
test('metrics report per-tenant stats', async () => {
  expect((await metrics()).last_hour_by_tenant?.length).toBeGreaterThan(0);
});
