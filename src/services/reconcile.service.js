import logger from '../utils/logger.js';
import pool from '../db/index.js';
import { jobQueue, enqueueJob } from './queue.service.js';

async function reconcileOne(row) {
  const entry = await jobQueue.getJob(row.id);
  if (!entry) return enqueueJob(row);

  const state = await entry.getState();
  if (!['completed', 'failed', 'unknown'].includes(state)) return;

  if (state === 'failed' && row.status !== 'PENDING') {
    return pool.query(
      `UPDATE jobs SET status = 'DEAD' WHERE id = $1 AND status = $2`,
      [row.id, row.status]);
  }
  await entry.remove(); // a leftover entry would block the same jobId
  return enqueueJob(row);
}

// Pages through ALL unfinished jobs, so healthy old ones can't hide newer ones
export async function reconcileJobs({ graceMs = 60_000, batch = 100 } = {}) {
  let lastId = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const { rows } = await pool.query(
      `SELECT id, type, payload, priority, scheduled_at, tenant_id, status
       FROM jobs
       WHERE id > $1
         AND created_at < NOW() - $2::int * INTERVAL '1 millisecond'
         AND (status IN ('PENDING', 'FAILED')
           OR (status = 'RUNNING' AND (locked_until IS NULL OR locked_until < NOW())))
       ORDER BY id LIMIT $3`,
      [lastId, graceMs, batch]);

    for (const row of rows) {
      await reconcileOne(row).catch((e) => logger.error({ err: e, jobId: row.id, tenantId: row.tenant_id }, 'Reconcile failed'));
    }
    if (rows.length < batch) return;
    lastId = rows.at(-1).id;
  }
}
