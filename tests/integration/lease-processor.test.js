import { test, expect, vi } from 'vitest';
import { handlers } from '../../src/worker/handlers/index.js';
import { DelayedError } from 'bullmq';
import pool from '../../src/db/index.js';
import { processJob } from '../../src/worker/processor.js';

test('job leased by another worker is delayed, not completed', async () => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status, locked_until)
     VALUES ('l', 'email', 'RUNNING', NOW() + INTERVAL '30 seconds') RETURNING id`);
  const id = rows[0].id;
  const job = { name: 'email', data: { dbJobId: id }, attemptsMade: 0, moveToDelayed: vi.fn() };

  await expect(processJob(job, 'bull-token')).rejects.toBeInstanceOf(DelayedError);

  expect(job.moveToDelayed).toHaveBeenCalledWith(expect.any(Number), 'bull-token');
  const saved = await pool.query('SELECT status, retry_count FROM jobs WHERE id = $1', [id]);
  expect(saved.rows[0]).toEqual({ status: 'RUNNING', retry_count: 0 });
});

test('worker that lost its lease cannot complete the job', async () => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status) VALUES ('s', 'email', 'PENDING') RETURNING id`);
  const id = rows[0].id;
  const original = handlers.email;
  // another worker takes over while our handler is running
  handlers.email = () => pool.query(
    'UPDATE jobs SET lock_token = gen_random_uuid() WHERE id = $1', [id]);
  try {
    await processJob({ name: 'email', data: { dbJobId: id }, attemptsMade: 0 });
  } finally {
    handlers.email = original;
  }
  const saved = await pool.query('SELECT status FROM jobs WHERE id = $1', [id]);
  expect(saved.rows[0].status).toBe('RUNNING');
});
