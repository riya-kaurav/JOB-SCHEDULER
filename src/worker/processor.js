import { UnrecoverableError } from 'bullmq';
import pool from '../db/index.js';
import { handlers } from './handlers/index.js';
import { claimJob } from './claim.js';

export async function processJob(job) {
  console.log("Processing job:", job.name, job.data);

  const handler = handlers[job.name];
  const jobId = job.data.dbJobId;
  const startTime = Date.now();

  try {
    // RUNNING
    if (!(await claimJob(jobId))) return; // cancelled: skip

    if (!handler) {
      throw new UnrecoverableError(`No handler for job type: ${job.name}`);
    }
    await handler(job);

    const duration = Date.now() - startTime;

    // SUCCESS LOG
    await pool.query(
      `INSERT INTO job_executions 
      (job_id, attempt, status, duration_ms) 
      VALUES ($1, $2, $3, $4)`,
      [jobId, job.attemptsMade + 1, "success", duration]
    );

    // COMPLETED
    await pool.query(
      `UPDATE jobs 
       SET status = $1, completed_at = NOW() 
       WHERE id = $2`,
      ["COMPLETED", jobId]
    );

  } catch (error) {
    const duration = Date.now() - startTime;

    // FAILURE LOG
    await pool.query(
      `INSERT INTO job_executions 
      (job_id, attempt, status, error, duration_ms) 
      VALUES ($1, $2, $3, $4, $5)`,
      [
        jobId,
        job.attemptsMade + 1,
        "failed",
        error.message,
        duration,
      ]
    );

    // TEMP FAILED
    await pool.query(
      `UPDATE jobs 
       SET retry_count = retry_count + 1, status = $1 
       WHERE id = $2`,
      ["FAILED", jobId]
    );

    console.error(
      `Job ${jobId} failed (attempt ${job.attemptsMade + 1}):`,
      error.message
    );

    throw error; // let BullMQ retry
  }
}

export async function handleFailed(job, err) {
try {
  //  CRITICAL FIX
  if (!(err instanceof UnrecoverableError) && job.attemptsMade < job.opts.attempts) return;

  const jobId = job.data.dbJobId;

  console.log("Marking DEAD:", jobId);

  await pool.query(
    `UPDATE jobs SET status = $1 WHERE id = $2`,
    ["DEAD", jobId]
  );

} catch (e) {
  console.error("Final failure update error:", e.message);
}
}
