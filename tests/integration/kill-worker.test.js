import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test, expect, vi } from 'vitest';
import pool from '../../src/db/index.js';
import { jobQueue, enqueueJob } from '../../src/services/queue.service.js';

const startWorker = () => spawn('node', ['src/worker/worker.js'], { stdio: 'ignore' });
const count = async (sql, id) => Number((await pool.query(sql, [id])).rows[0].count);
const statusOf = async (id) =>
  (await pool.query('SELECT status FROM jobs WHERE id = $1', [id])).rows[0].status;

test('SIGKILL after the effect: job completes, effect applied once', async () => {
  await jobQueue.obliterate({ force: true }); // test Redis DB only
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status) VALUES ('k', 'email', 'PENDING') RETURNING *`);
  const { id } = rows[0];
  await enqueueJob(rows[0]);

  const lock = await pool.connect();
  let worker = startWorker();
  try {
    await vi.waitFor(async () => expect(await statusOf(id)).toBe('RUNNING'),
      { timeout: 10_000, interval: 50 });

    // Blocks UPDATEs on this row, but still allows inserts that reference it
    await lock.query('BEGIN');
    await lock.query('SELECT 1 FROM jobs WHERE id = $1 FOR NO KEY UPDATE', [id]);
    const { pid } = (await lock.query('SELECT pg_backend_pid() AS pid')).rows[0];
    const blocked = 'SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))';
    await vi.waitFor(async () => expect((await pool.query(blocked, [pid])).rowCount).toBeGreaterThan(0),
      { timeout: 10_000, interval: 50 });

    const exited = once(worker, 'exit');
    worker.kill('SIGKILL');
    await exited;
    // Postgres would still run the dead worker's waiting UPDATE, so end that session
    await pool.query(`SELECT pg_terminate_backend(pid) FROM (${blocked}) b`, [pid]);
    await lock.query('ROLLBACK');

    expect(await statusOf(id)).toBe('RUNNING');
    expect(await count('SELECT count(*) FROM job_effects WHERE job_id = $1', id)).toBe(1);

    worker = startWorker();
    await vi.waitFor(async () => expect(await statusOf(id)).toBe('COMPLETED'),
      { timeout: 100_000, interval: 1000 });
    expect(await count('SELECT count(*) FROM job_effects WHERE job_id = $1', id)).toBe(1);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
    worker.kill('SIGKILL');
  }
}, 150_000);
