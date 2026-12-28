import { setTimeout } from 'node:timers';
import redis from './cache/redis.js';
import pool from './db/index.js';
import { jobQueue } from './services/queue.service.js';

import {buildApp} from './app.js';
import authMiddleware from './middlewares/auth.middleware.js';


const PORT = process.env.PORT || 3000;
const fastify = buildApp();
fastify.decorate('authMiddleware', authMiddleware);

const start = async () => {
  try {
    await fastify.listen({ port: PORT, host: '0.0.0.0' });
    fastify.log.info(`Server running on port ${PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();

let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  fastify.log.info(`${signal}: draining`);
  setTimeout(() => process.exit(1), 25_000).unref();
  try {
    await fastify.close(); // waits for requests in progress
    await jobQueue.close();
    await redis.quit();
    await pool.end();
    process.exit(0);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
