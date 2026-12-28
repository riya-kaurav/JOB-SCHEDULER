import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test, expect, vi } from 'vitest';
import pool from '../../src/db/index.js';
import { jobQueue, enqueueJob } from '../../src/services/queue.service.js';

test('SIGTERM lets the running job finish, then exits 0', async () => {
  await jobQueue.obliterate({ force: true }); // test Redis DB only
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status) VALUES ('s', 'email', 'PENDING') RETURNING *`);
  await enqueueJob(rows[0]);

  const child = spawn('node', ['src/worker/worker.js']);
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  await vi.waitFor(() => expect(out).toContain(rows[0].id), { timeout: 10_000 });
  const exited = once(child, 'exit');
  child.kill('SIGTERM');

  expect((await exited)[0]).toBe(0);
  const saved = await pool.query('SELECT status FROM jobs WHERE id = $1', [rows[0].id]);
  expect(saved.rows[0].status).toBe('COMPLETED');
}, 30_000);
