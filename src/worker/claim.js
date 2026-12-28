import pool from '../db/index.js';

export const LEASE_MS = 30_000;

// One UPDATE checks and claims, so two workers can't both win
export async function claimJob(jobId, leaseMs = LEASE_MS) {
  const { rows } = await pool.query(
    `UPDATE jobs
     SET status = 'RUNNING', lock_token = gen_random_uuid(),
         locked_until = NOW() + $2::int * INTERVAL '1 millisecond'
     WHERE id = $1
       AND (status IN ('PENDING', 'FAILED')
         OR (status = 'RUNNING' AND (locked_until IS NULL OR locked_until < NOW())))
     RETURNING lock_token`,
    [jobId, leaseMs]);
  return rows[0]?.lock_token ?? null;
}

// Heartbeat: only the current lease owner can extend
export async function renewLease(jobId, token, leaseMs = LEASE_MS) {
  const { rowCount } = await pool.query(
    `UPDATE jobs SET locked_until = NOW() + $3::int * INTERVAL '1 millisecond'
     WHERE id = $1 AND lock_token = $2 AND status = 'RUNNING'`,
    [jobId, token, leaseMs]);
  return rowCount === 1;
}
