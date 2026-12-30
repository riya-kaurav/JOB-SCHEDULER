import 'dotenv/config';

import Fastify from 'fastify';
import { z } from 'zod';
import authRoutes from './api/routes/auth.routes.js';
import fastifyJwt from '@fastify/jwt';
import logger from './utils/logger.js';
import { metricsAuth } from './middlewares/metrics.middleware.js';
import crypto from 'crypto';
import  redis from './cache/redis.js';
import jobsRoutes from './api/routes/jobs.routes.js';
import { getTenantStats } from './services/metrics.service.js';
import pool from './db/index.js'
import schedulesRoutes from './api/routes/schedule.routes.js';
import {jobQueue} from './services/queue.service.js';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  serializerCompiler,
  validatorCompiler,
  jsonSchemaTransform,
} from 'fastify-type-provider-zod';


export function buildApp({ testMode = false} = {}) {
const fastify = Fastify({ 
  logger: testMode? false : {instance: logger},  
  genReqId: () => crypto.randomUUID()
 });

fastify.decorate('redis', redis)
fastify.decorate('db', pool)

fastify.setValidatorCompiler(validatorCompiler);
fastify.setSerializerCompiler(serializerCompiler);

// One shape for every client error (4xx)
fastify.setErrorHandler((error, request, reply) => {
  const status = error.statusCode ?? 500;
  if (status >= 500) return reply.send(error); // Fastify's default handling

  const errors = error.validation
    ? error.validation.map((v) => ({ path: v.instancePath, message: v.message }))
    : [{ path: '', message: error.message }];

  return reply.code(status).send({ success: false, errors });
});

fastify.register(fastifyJwt, {
  secret: process.env.JWT_SECRET,
});


 fastify.register(swagger, {
  openapi: {
    info: {
      title: 'Distributed Job Scheduler',
      description: 'Multi-tenant distributed job scheduling system',
      version: '1.0.0',
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
        metricsToken: { type: 'http', scheme: 'bearer' },
        apiKey: { type: 'apiKey', in: 'header', name: 'x-api-key' },
      },
    },
  },
  transform: jsonSchemaTransform,  // <-- this line is the key addition
});

// the UI is off in production unless asked for
if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_DOCS === 'true') {
  fastify.register(swaggerUi, {
  routePrefix: '/docs',
  uiConfig: {
    docExpansion: 'list'
  }
});
}

// every secured route can answer 401
fastify.addHook('onRoute', ({ schema }) => {
  if (!schema?.security) return;
  schema.response = { 401: z.looseObject({}), ...schema.response };
});

// registered after swagger, so these appear in the spec
fastify.register(async (fastify) => {
// Health check end point with detailed service status
const any = z.looseObject({});
fastify.get('/health', { schema: { tags: ['Ops'], summary: 'Database and Redis status',
  response: { 200: any, 503: any } } }, async (request, reply) => {
  const services = {
    database: { status: 'ok' },
    redis: { status: 'ok' }
  };

  // Run checks in parallel for efficiency
  await Promise.all([
    (async () => {
      try {
        await pool.query('SELECT 1');
      } catch (err) {
        services.database = {
          status: 'error',
          message: err.message
        };
      }
    })(),

    (async () => {
      try {
        await redis.ping();
      } catch (err) {
        services.redis = {
          status: 'error',
          message: err.message
        };
      }
    })()
  ]);

  const isHealthy =
    services.database.status === 'ok' &&
    services.redis.status === 'ok';

  const response = {
    status: isHealthy ? 'ok' : 'error',
    services
  };

  if (!isHealthy) {
    return reply.code(503).send(response);
  }

  return reply.code(200).send(response);
});

// Metrics endpoint for monitoring
fastify.get('/metrics', { onRequest: metricsAuth, schema: {
  tags: ['Ops'], summary: 'Queue and per-tenant stats (operator token)',
  security: [{ metricsToken: [] }], response: { 200: any, 500: any } } }, async (request, reply) => {
  try {
    const [dbResult, queueCounts, tenantStats] = await Promise.all([
      pool.query(`
        SELECT status, COUNT(*) AS count
        FROM jobs
        GROUP BY status
      `),
      jobQueue.getJobCounts('waiting', 'prioritized', 'active', 'delayed'),
      getTenantStats()
    ]);

    // Default structure
    const byStatus = {
      PENDING: 0,
      COMPLETED: 0,
      FAILED: 0,
      DEAD: 0
    };

    for (const row of dbResult.rows) {
      const status = row.status;
      const count = Number(row.count);

      byStatus[status] = count; // allow overwrite or new status
    }

    const response = {
      last_hour_by_tenant: tenantStats,
      jobs: {
        by_status: byStatus
      },
      queue: {
        waiting: (queueCounts.waiting || 0) + (queueCounts.prioritized || 0),
        active: queueCounts.active || 0,
        delayed: queueCounts.delayed || 0
      }
    };

    return reply
      .type('application/json')
      .code(200)
      .send(response);

  } catch (err) {
    request.log.error({ err }, 'Metrics endpoint failed');

    return reply.code(500).send({
      status: 'error',
      message: 'Failed to fetch metrics'
    });
  }
});
});

fastify.register(authRoutes, { prefix: '/api/v1/auth' });
fastify.register(jobsRoutes, { prefix: '/api/v1' });
fastify.register(schedulesRoutes);


return fastify;
}