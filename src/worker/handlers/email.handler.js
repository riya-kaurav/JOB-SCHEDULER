import { setTimeout as sleep } from 'node:timers/promises';
import { applyOnce } from '../effects.js';

export const emailHandler = async (job, { signal } = {}) => {
  console.log("EMAIL JOB STARTED");
  console.log("Data:", job.data);

  // 🔴 TEST MODE: force failure if payload says so
  if (job.data.payload?.fail === true) {
    console.log("Forcing failure for testing...");
    throw new Error("Intentional failure");
  }

  // simulate work
  await sleep(1000, undefined, { signal });

  if (!(await applyOnce(job.data.dbJobId, 'email'))) console.log('Duplicate run: effect skipped');
  console.log("EMAIL JOB DONE");
};