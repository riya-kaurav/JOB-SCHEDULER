import { jobLogger } from '../../utils/job-logger.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { applyOnce } from '../effects.js';

export const reportHandler = async (job, { signal } = {}) => {
  jobLogger(job).info(" REPORT JOB STARTED");

  // simulate work
  await sleep(1500, undefined, { signal });

  if (!(await applyOnce(job.data.dbJobId, 'report'))) jobLogger(job).info('Duplicate run: effect skipped');
  jobLogger(job).info(" REPORT JOB DONE");
};