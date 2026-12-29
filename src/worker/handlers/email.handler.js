import { jobLogger } from '../../utils/job-logger.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { applyOnce } from '../effects.js';

export const emailHandler = async (job, { signal } = {}) => {
  jobLogger(job).info("EMAIL JOB STARTED");

  // 🔴 TEST MODE: force failure if payload says so
  if (job.data.payload?.fail === true) {
    throw new Error("Intentional failure");
  }

  // simulate work
  await sleep(1000, undefined, { signal });

  if (!(await applyOnce(job.data.dbJobId, 'email'))) jobLogger(job).info('Duplicate run: effect skipped');
  jobLogger(job).info("EMAIL JOB DONE");
};