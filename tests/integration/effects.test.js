import { test, expect } from 'vitest';
import pool from '../../src/db/index.js';
import { processJob } from '../../src/worker/processor.js';

test.each(['email', 'report'])('re-running a %s job applies its effect once', async (type) => {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status) VALUES ('e', $1, 'PENDING') RETURNING id`, [type]);
  const id = rows[0].id;
  const job = { name: type, data: { dbJobId: id }, attemptsMade: 0 };

  await processJob(job);
  // crash before COMPLETED was saved
  await pool.query(`UPDATE jobs SET status = 'PENDING' WHERE id = $1`, [id]);
  await processJob(job);

  const effects = await pool.query('SELECT 1 FROM job_effects WHERE job_id = $1', [id]);
  expect(effects.rowCount).toBe(1);
});
