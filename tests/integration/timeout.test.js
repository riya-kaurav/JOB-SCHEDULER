import { test, expect } from 'vitest';
import pool from '../../src/db/index.js';
import { handlers } from '../../src/worker/handlers/index.js';
import { processJob } from '../../src/worker/processor.js';
import { limits } from '../../src/worker/timeout.js';

test('hung handler fails the attempt and is told to stop', async () => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status) VALUES ('t', 'email', 'PENDING') RETURNING id`);
  const id = rows[0].id;
  let signal;
  handlers.email = (job, opts) => {
    signal = opts?.signal;
    return new Promise(() => {}); // never finishes
  };
  limits.handlerMs = 100;

  const job = { name: 'email', data: { dbJobId: id }, attemptsMade: 0 };
  await expect(processJob(job)).rejects.toThrow('timed out');

  expect(signal.aborted).toBe(true);
  const saved = await pool.query('SELECT status, locked_until FROM jobs WHERE id = $1', [id]);
  expect(saved.rows[0]).toEqual({ status: 'FAILED', locked_until: null });
});
