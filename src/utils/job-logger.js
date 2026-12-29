import logger from './logger.js';

export const jobLogger = (job) =>
  logger.child({ jobId: job.data.dbJobId, tenantId: job.data.tenantId });
