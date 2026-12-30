import 'dotenv/config';
import logger from '../utils/logger.js';
import { setTimeout } from 'node:timers';
import { Worker } from 'bullmq';
import redis from '../cache/redis.js';
import pool from '../db/index.js';
import { jobQueue } from '../services/queue.service.js';
import { processJob, handleFailed } from './processor.js';
import { startScheduler } from './scheduler.js';
import { startReconciler } from './reconciler.js';

const worker = new Worker('jobs', processJob, { connection: redis, concurrency: 5 });
worker.on('failed', handleFailed);
const stopScheduler = startScheduler();
const stopReconciler = startReconciler();

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  logger.info({ signal }, 'Draining');
  setTimeout(() => process.exit(1), 25_000).unref(); // never hang forever
  try {
    // worker.close() stops taking jobs and waits for active ones
    await Promise.all([stopScheduler(), stopReconciler(), worker.close()]);
    await jobQueue.close();
    await redis.quit();
    await pool.end();
    process.exit(0);
  } catch (e) {
    logger.error({ err: e }, 'Shutdown failed');
    process.exit(1);
  }
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
logger.info('Worker running');
