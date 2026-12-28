import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { UnrecoverableError } from 'bullmq';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';
import { processJob, handleFailed } from '../../src/worker/processor.js';

let app;

beforeAll(async () => {
  app = buildApp();
  await app.ready();
  await pool.query('TRUNCATE tenants, users, api_keys, jobs, job_executions CASCADE');
  await request(app.server).post('/api/v1/auth/register')
    .send({ tenantName: 'Worker Org', email: 'w@example.com', password: 'password123' });
});

afterAll(async () => { await app.close(); });

test('unknown job type fails once and goes DEAD with a reason', async () => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (tenant_id, name, type, status, priority)
     VALUES ((SELECT id FROM tenants LIMIT 1), 'x', 'nope', 'PENDING', 2)
     RETURNING id`);
  const id = rows[0].id;
  const job = { name: 'nope', data: { dbJobId: id }, attemptsMade: 0, opts: { attempts: 3 } };

  const err = await processJob(job).catch((e) => e);
  expect(err).toBeInstanceOf(UnrecoverableError);

  await handleFailed({ ...job, attemptsMade: 1 }, err);

  const saved = await pool.query('SELECT status FROM jobs WHERE id = $1', [id]);
  expect(saved.rows[0].status).toBe('DEAD');
  const runs = await pool.query('SELECT error FROM job_executions WHERE job_id = $1', [id]);
  expect(runs.rows).toHaveLength(1);
  expect(runs.rows[0].error).toContain('nope');
});
