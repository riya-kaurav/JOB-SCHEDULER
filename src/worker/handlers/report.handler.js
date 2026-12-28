import { setTimeout as sleep } from 'node:timers/promises';
import { applyOnce } from '../effects.js';

export const reportHandler = async (job, { signal } = {}) => {
  console.log(" REPORT JOB STARTED");
  console.log("Data:", job.data);

  // simulate work
  await sleep(1500, undefined, { signal });

  if (!(await applyOnce(job.data.dbJobId, 'report'))) console.log('Duplicate run: effect skipped');
  console.log(" REPORT JOB DONE");
};