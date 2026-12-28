import cron from 'node-cron';
import pool from '../db/index.js';
import { enqueueJob } from '../services/queue.service.js';

import {
  loadDueSchedulesForProcessing,
  createJobRecord,
  updateScheduleAfterRun
} from '../services/schedule.service.js';

export async function tick() {
  const client = await pool.connect();
  const jobsToEnqueue = [];

  try {
    await client.query('BEGIN');

    const schedules = await loadDueSchedulesForProcessing(client);

    for (const schedule of schedules) {
      await client.query('SAVEPOINT one_schedule');
      try {
        const job = await createJobRecord(client, schedule);
        await updateScheduleAfterRun(client, schedule);
        await client.query('RELEASE SAVEPOINT one_schedule');
        jobsToEnqueue.push(job);
      } catch (err) {
        await client.query('ROLLBACK TO SAVEPOINT one_schedule');
        console.error(`Schedule ${schedule.id} failed:`, err.message);
        if (err.code === 'BAD_CRON') {
          await client.query('UPDATE job_schedules SET is_active = false WHERE id = $1', [schedule.id]);
        }
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Scheduler tick failed:', err.message);
    return;
  } finally {
    client.release();
  }

  // enqueue AFTER commit
  for (const job of jobsToEnqueue) {
    try {
      await enqueueJob(job);
    } catch (err) {
      console.error(`Enqueue failed for job ${job.id}:`, err.message);
      // safe to retry later if needed
    }
  }
}

export function startScheduler() {
  let running = Promise.resolve();
  const task = cron.schedule("* * * * *", () => (running = tick()));
  console.log("Scheduler started");
  return async () => { await task.stop(); await running; };
}
