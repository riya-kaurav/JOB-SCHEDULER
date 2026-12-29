import pool from '../db/index.js';

export async function getTenantStats() {
  const { rows } = await pool.query(`
    SELECT j.tenant_id, COUNT(*)::int AS runs,
      COUNT(*) FILTER (WHERE e.status = 'failed')::int AS failures,
      COUNT(*) FILTER (WHERE e.attempt > 1)::int AS retries,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY e.wait_ms) AS wait_p95_ms,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY e.duration_ms) AS run_p95_ms
    FROM job_executions e JOIN jobs j ON j.id = e.job_id
    WHERE e.executed_at > NOW() - INTERVAL '1 hour'
    GROUP BY j.tenant_id`);
  return rows;
}
