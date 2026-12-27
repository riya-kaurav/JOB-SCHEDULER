import pool from '../db/index.js';

// Atomically mark a job RUNNING, unless it was cancelled
export async function claimJob(jobId) {
  const { rowCount } = await pool.query(
    `UPDATE jobs SET status = 'RUNNING' WHERE id = $1 AND status <> 'CANCELLED'`,
    [jobId]
  );
  return rowCount === 1;
}
