import { jobLogger } from '../utils/job-logger.js';
import { runWithTimeout } from './timeout.js';
import { setInterval, clearInterval } from 'node:timers';
import { UnrecoverableError, DelayedError } from 'bullmq';
import pool from '../db/index.js';
import { handlers } from './handlers/index.js';
import { claimJob, renewLease, LEASE_MS } from './claim.js';

// Claim refused: skip finished jobs, postpone everything else
async function skipOrDelay(job, jobId, bullToken) {
  const { rows } = await pool.query('SELECT status, locked_until FROM jobs WHERE id = $1', [jobId]);
  const row = rows[0];
  if (!row || ['CANCELLED', 'COMPLETED', 'DEAD'].includes(row.status)) return;
  const until = row.locked_until?.getTime() ?? Date.now();
  await job.moveToDelayed(until + 1000, bullToken);
  throw new DelayedError();
}

export async function processJob(job, bullToken) {
  const log = jobLogger(job);
  log.info({ type: job.name }, 'Processing job');

  const handler = handlers[job.name];
  const jobId = job.data.dbJobId;
  const startTime = Date.now();
  // first attempt only: later ones would include backoff
  const waitMs = job.attemptsMade === 0 && job.timestamp
    ? Math.max(0, startTime - job.timestamp - (job.opts?.delay ?? 0)) : null;

  const leaseToken = await claimJob(jobId);
  if (!leaseToken) return skipOrDelay(job, jobId, bullToken);

  // Heartbeat: keep the lease; stop the handler if we lost it
  const lease = new globalThis.AbortController();
  const heartbeat = setInterval(() => {
    renewLease(jobId, leaseToken).then((ok) => {
      if (!ok) lease.abort(new Error('Lease lost'));
    }).catch((e) => log.error({ err: e }, 'Lease renewal failed'));
  }, LEASE_MS / 3);

  try {

    if (!handler) {
      throw new UnrecoverableError(`No handler for job type: ${job.name}`);
    }
    await runWithTimeout(handler, job, lease.signal);

    const duration = Date.now() - startTime;

    // SUCCESS LOG
    await pool.query(
      `INSERT INTO job_executions 
      (job_id, attempt, status, duration_ms, wait_ms)
      VALUES ($1, $2, $3, $4, $5)`,
      [jobId, job.attemptsMade + 1, "success", duration, waitMs]
    );

    // COMPLETED
    await pool.query(
      `UPDATE jobs 
       SET status = $1, completed_at = NOW(), locked_until = NULL, lock_token = NULL 
       WHERE id = $2 AND lock_token = $3`,
      ["COMPLETED", jobId, leaseToken]
    );

  } catch (error) {
    const duration = Date.now() - startTime;

    // FAILURE LOG
    await pool.query(
      `INSERT INTO job_executions 
      (job_id, attempt, status, error, duration_ms, wait_ms)
      VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        jobId,
        job.attemptsMade + 1,
        "failed",
        error.message,
        duration,
        waitMs,
      ]
    );

    // DEAD if no retry is left, written while we still hold the lease
    const final = error instanceof UnrecoverableError
      || job.attemptsMade + 1 >= job.opts?.attempts;
    await pool.query(
      `UPDATE jobs 
       SET retry_count = retry_count + 1, status = $1, locked_until = NULL, lock_token = NULL 
       WHERE id = $2 AND lock_token = $3`,
      [final ? "DEAD" : "FAILED", jobId, leaseToken]
    );

    log.error({ err: error, attempt: job.attemptsMade + 1 }, 'Job failed');

    throw error; // let BullMQ retry
  } finally {
    clearInterval(heartbeat);
  }
}

export async function handleFailed(job, err) {
try {
  //  CRITICAL FIX
  if (!(err instanceof UnrecoverableError) && job.attemptsMade < job.opts.attempts) return;

  const jobId = job.data.dbJobId;

  const { rowCount } = await pool.query(
    `UPDATE jobs SET status = 'DEAD', lock_token = NULL, locked_until = NULL
     WHERE id = $1 AND (status IN ('PENDING', 'FAILED')
       OR (status = 'RUNNING' AND (locked_until IS NULL OR locked_until < NOW())))`,
    [jobId]);
  if (rowCount) jobLogger(job).warn('Marked DEAD');

} catch (e) {
  jobLogger(job).error({ err: e }, 'Final failure update error');
}
}
