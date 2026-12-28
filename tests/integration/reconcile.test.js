import { test, expect, vi } from 'vitest';
import pool from '../../src/db/index.js';
import { jobQueue } from '../../src/services/queue.service.js';
import { reconcileJobs } from '../../src/services/reconcile.service.js';

async function insert(status, age = '5 minutes', lease = null) {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status, created_at, locked_until)
     VALUES ('r', 'email', $1, NOW() - $2::interval, NOW() + $3::interval) RETURNING id`,
    [status, age, lease]);
  return rows[0].id;
}

test.each([['PENDING', null], ['FAILED', null], ['RUNNING', '-1 second']])(
  'stranded %s job is re-enqueued', async (status, lease) => {
    const id = await insert(status, '5 minutes', lease);
    await reconcileJobs();
    expect(await jobQueue.getJob(id)).toBeTruthy();
  });

test('new jobs and live leases are left alone', async () => {
  const fresh = await insert('PENDING', '0 seconds');
  const live = await insert('RUNNING', '5 minutes', '30 seconds');
  await reconcileJobs();
  expect(await jobQueue.getJob(fresh)).toBeFalsy();
  expect(await jobQueue.getJob(live)).toBeFalsy();
});

test('job that exhausted retries in Redis is marked DEAD', async () => {
  const id = await insert('FAILED');
  const original = jobQueue.getJob.bind(jobQueue);
  const spy = vi.spyOn(jobQueue, 'getJob').mockImplementation(async (jobId) =>
    jobId === id ? { getState: async () => 'failed' } : original(jobId));
  await reconcileJobs();
  spy.mockRestore();
  const { rows } = await pool.query('SELECT status FROM jobs WHERE id = $1', [id]);
  expect(rows[0].status).toBe('DEAD');
});
