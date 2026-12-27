import { test, expect } from 'vitest';
import pool from '../../src/db/index.js';
import { claimJob } from '../../src/worker/claim.js';

test.each([['PENDING', true], ['FAILED', true], ['CANCELLED', false]])(
  'claim %s job -> %s',
  async (status, expected) => {
    const { rows } = await pool.query(
      `INSERT INTO jobs (name, type, status) VALUES ('c', 'email', $1) RETURNING id`,
      [status]
    );
    expect(await claimJob(rows[0].id)).toBe(expected);
  }
);
