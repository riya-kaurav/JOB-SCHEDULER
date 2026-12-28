import { test, expect } from 'vitest';
import pool from '../../src/db/index.js';
import redis from '../../src/cache/redis.js';
import { jobQueue, enqueueJob } from '../../src/services/queue.service.js';
import { reconcileJobs } from '../../src/services/reconcile.service.js';
import { processJob } from '../../src/worker/processor.js';

test('after a Redis wipe the reconciler restores the job', async () => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status) VALUES ('w', 'email', 'PENDING') RETURNING *`);
  const { id } = rows[0];
  await enqueueJob(rows[0]);

  await redis.flushdb(); // test Redis DB only (enforced in tests/setup.js)
  expect(await jobQueue.getJob(id)).toBeFalsy();

  await reconcileJobs({ graceMs: 0 });
  const restored = await jobQueue.getJob(id);
  expect(restored).toBeTruthy();

  await processJob(restored);
  const saved = await pool.query('SELECT status FROM jobs WHERE id = $1', [id]);
  expect(saved.rows[0].status).toBe('COMPLETED');
}, 60_000);
