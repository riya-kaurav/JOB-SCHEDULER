import { test, expect } from 'vitest';
import pool from '../../src/db/index.js';
import { claimJob, renewLease } from '../../src/worker/claim.js';

async function insert(status) {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status) VALUES ('c', 'email', $1) RETURNING id`,
    [status]);
  return rows[0].id;
}

test.each([['PENDING', true], ['FAILED', true], ['CANCELLED', false],
  ['COMPLETED', false], ['DEAD', false]])('claim %s job -> %s', async (status, ok) => {
  expect(Boolean(await claimJob(await insert(status)))).toBe(ok);
});

test('two parallel claims: only one wins', async () => {
  const id = await insert('PENDING');
  const results = await Promise.all([claimJob(id), claimJob(id)]);
  expect(results.filter(Boolean)).toHaveLength(1);
});

test('RUNNING is claimable only after the lease expires', async () => {
  const id = await insert('PENDING');
  const first = await claimJob(id);
  expect(await claimJob(id)).toBeNull();
  await pool.query(`UPDATE jobs SET locked_until = NOW() - INTERVAL '1 second' WHERE id = $1`, [id]);
  const second = await claimJob(id);
  expect(second).toBeTruthy();
  expect(await renewLease(id, first)).toBe(false);
  expect(await renewLease(id, second)).toBe(true);
});
