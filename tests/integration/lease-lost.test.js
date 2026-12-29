import { test, expect, vi } from 'vitest';
import { setTimeout, clearTimeout } from 'node:timers';
import pool from '../../src/db/index.js';
import { handlers } from '../../src/worker/handlers/index.js';
import { processJob } from '../../src/worker/processor.js';

// heartbeat = LEASE_MS / 3 = 100ms
vi.mock('../../src/worker/claim.js', async (load) => ({ ...(await load()), LEASE_MS: 300 }));

test('losing the lease aborts the handler and fails the attempt', async () => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status) VALUES ('ll', 'email', 'PENDING') RETURNING id`);
  const id = rows[0].id;
  const original = handlers.email;
  let aborted;
  handlers.email = async (job, { signal }) => {
    await pool.query('UPDATE jobs SET lock_token = gen_random_uuid() WHERE id = $1', [id]);
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 1000);
      signal.addEventListener('abort', () => { clearTimeout(t); resolve(); });
    });
    aborted = signal.aborted;
  };
  const err = await processJob({ name: 'email', data: { dbJobId: id }, attemptsMade: 0 })
    .catch((e) => e);
  handlers.email = original;
  expect(aborted).toBe(true);
  expect(err?.message).toMatch(/lease lost/i);
});
