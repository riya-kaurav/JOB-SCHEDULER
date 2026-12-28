import { applyOnce } from '../effects.js';

export const reportHandler = async (job) => {
  console.log(" REPORT JOB STARTED");
  console.log("Data:", job.data);

  // simulate work
  await new Promise((resolve) => setTimeout(resolve, 1500));

  if (!(await applyOnce(job.data.dbJobId, 'report'))) console.log('Duplicate run: effect skipped');
  console.log(" REPORT JOB DONE");
};