import 'dotenv/config';
import { Worker } from 'bullmq';
import redis from '../cache/redis.js';
import { processJob, handleFailed } from './processor.js';
import { startScheduler } from './scheduler.js';

const worker = new Worker('jobs', processJob, { connection: redis, concurrency: 5 });
worker.on('failed', handleFailed);
startScheduler();
console.log('Worker running...');
