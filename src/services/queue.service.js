import { Queue } from 'bullmq';
import pool from '../db/index.js';
import redis from '../cache/redis.js';

export const jobQueue = new Queue('jobs', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: 'exponential', delay: 2000 },
    removeOnComplete: false,
    removeOnFail: false,
  }
});

// Position in the tenant's own backlog (capped to keep the count cheap)
async function tenantRank(tenantId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS n FROM (SELECT 1 FROM jobs
     WHERE tenant_id = $1 AND status = 'PENDING'
       AND (scheduled_at IS NULL OR scheduled_at <= NOW()) LIMIT 10000) t`,
    [tenantId]);
  return Math.max(rows[0].n, 1);
}

// Lower runs first: rank * weight, so no tenant can jump the line with priority 1
export async function enqueueJob(job) {
  const priorityMap = { 1: 1, 2: 2, 3: 4 };

  const delay = job.scheduled_at
    ? Math.max(new Date(job.scheduled_at) - Date.now(), 0)
    : 0;

  return await jobQueue.add(
    job.type,
    {
      dbJobId: job.id,
      payload: job.payload,
      tenantId: job.tenant_id
    },
    {
      priority: (priorityMap[job.priority] ?? 2) * await tenantRank(job.tenant_id),
      delay,
      jobId: job.id // idempotency
    }
  );
}