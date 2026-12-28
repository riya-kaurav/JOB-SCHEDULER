import { test, expect } from 'vitest';
import pool from '../../src/db/index.js';
import { tick } from '../../src/worker/scheduler.js';

test('a bad schedule is deactivated and the good one still runs', async () => {
  await pool.query('TRUNCATE job_schedules, tenants CASCADE');
  const tenant = (await pool.query(
    `INSERT INTO tenants (name) VALUES ('sched') RETURNING id`)).rows[0].id;
  const add = async (cron) => (await pool.query(
    `INSERT INTO job_schedules (tenant_id, job_type, cron_expr, next_run, is_active)
     VALUES ($1, 'email', $2, NOW() - INTERVAL '1 minute', true) RETURNING id`,
    [tenant, cron])).rows[0].id;
  const bad = await add('bad');
  await add('* * * * *');

  await tick();

  const jobs = await pool.query('SELECT 1 FROM jobs WHERE tenant_id = $1', [tenant]);
  expect(jobs.rowCount).toBe(1);
  const saved = await pool.query('SELECT is_active FROM job_schedules WHERE id = $1', [bad]);
  expect(saved.rows[0].is_active).toBe(false);
});
