import pool from '../db/index.js';

// Returns false if this job's effect was already applied
export async function applyOnce(jobId, effect) {
  const { rowCount } = await pool.query(
    `INSERT INTO job_effects (job_id, effect) VALUES ($1, $2)
     ON CONFLICT (job_id) DO NOTHING`,
    [jobId, effect]);
  return rowCount === 1;
}
