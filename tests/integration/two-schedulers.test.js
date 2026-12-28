import { test, expect } from 'vitest';
import pool from '../../src/db/index.js';
import { tick } from '../../src/worker/scheduler.js';

test('two schedulers create only one job per due schedule', async () => {
  const t = (await pool.query("INSERT INTO tenants (name) VALUES ('two') RETURNING id")).rows[0];
  await pool.query(
    `INSERT INTO job_schedules (tenant_id, job_type, cron_expr, next_run)
     VALUES ($1, 'email', '0 9 * * 1', NOW() - INTERVAL '1 minute')`, [t.id]);
  await Promise.all([tick(), tick()]);
  const { rows } = await pool.query('SELECT id FROM jobs WHERE tenant_id = $1', [t.id]);
  expect(rows).toHaveLength(1);
});
