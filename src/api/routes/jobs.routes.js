import { z } from 'zod';
import {
  createJobHandler, getJobsHandler, getJobByIdHandler,
  cancelJobHandler, getDeadLetterJobsHandler, retryJobHandler
} from '../controllers/jobs.controller.js';
import authMiddleware from '../../middlewares/auth.middleware.js';
import { rateLimitMiddleware } from '../../middlewares/rateLimit.middleware.js';

const securitySchemes = [{ bearerAuth: [] }, { apiKey: [] }];

const jobStatus = z.enum(['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'DEAD', 'CANCELLED']);

// DB gives Date objects; the API sends ISO strings
const isoDate = z.codec(z.iso.datetime(), z.date(), {
  decode: (s) => new Date(s),
  encode: (d) => d.toISOString(),
});

const jobSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  payload: z.any().nullable(),
  priority: z.number().int(),
  scheduled_at: isoDate.nullable(),
  status: jobStatus,
  created_at: isoDate,
});

const jobWithExecutions = jobSchema.extend({
  executions: z.array(z.object({
    attempt: z.number(),
    status: z.string(),
    error: z.string().nullable(),
    duration_ms: z.number().nullable(),
    executed_at: isoDate,
  })),
});

const errorResponse = z.object({ message: z.string() }).or(
  z.object({ success: z.literal(false), message: z.string() })
);

async function jobsRoutes(fastify, _options) {
  fastify.post('/jobs', {
    onRequest: authMiddleware,
    preHandler: rateLimitMiddleware,
    schema: {
      tags: ['Jobs'],
      summary: 'Create a new job',
      headers: z.looseObject({
        'idempotency-key': z.string().optional()
          .describe('1-255 chars. Repeating a request with the same key returns the same job'),
      }),
      security: securitySchemes,
      body: z.object({
        name: z.string().min(1),
        type: z.string().min(1),
        payload: z.any().optional(),
        priority: z.number().int().min(1).max(3).optional().default(2),
        scheduled_at: z.string().datetime().optional(),
      }),
      response: {
        201: z.object({ success: z.literal(true), data: jobSchema }),
        200: z.object({ success: z.literal(true), data: jobSchema }),
        422: z.object({ success: z.literal(false), message: z.string() }),
        400: z.object({ success: z.literal(false), errors: z.array(z.any()) }),
        429: z.looseObject({ error: z.string() }),
        500: errorResponse,
      },
    },
  }, createJobHandler);

  fastify.get('/jobs', {
    onRequest: authMiddleware,
    schema: {
      tags: ['Jobs'],
      summary: 'List jobs (paginated)',
      security: securitySchemes,
      querystring: z.object({
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).optional(),
        status: jobStatus.optional(),
      }),
      response: {
        200: z.object({
          success: z.literal(true),
          data: z.array(jobSchema),
          meta: z.object({ total: z.number(), page: z.number(), limit: z.number() }),
        }),
      },
    },
  }, getJobsHandler);

  fastify.get('/jobs/dead-letter', {
    onRequest: authMiddleware,
    schema: {
      tags: ['Jobs'],
      summary: 'List dead-letter jobs (admin only)',
      security: securitySchemes,
      querystring: z.object({
        page: z.coerce.number().int().min(1).optional(),
        limit: z.coerce.number().int().min(1).optional(),
      }),
      response: {
        200: z.object({
          success: z.literal(true),
          data: z.array(jobSchema),
          pagination: z.object({
            total: z.number(), page: z.number(), limit: z.number(), totalPages: z.number(),
          }),
        }),
        403: z.object({ success: z.literal(false), message: z.string() }),
      },
    },
  }, getDeadLetterJobsHandler);

  fastify.get('/jobs/:id', {
    onRequest: authMiddleware,
    schema: {
      tags: ['Jobs'],
      summary: 'Get job by id, including execution history',
      security: securitySchemes,
      params: z.object({ id: z.uuid() }),
      response: {
        200: z.object({ success: z.literal(true), data: jobWithExecutions }),
        404: z.object({ message: z.string() }),
      },
    },
  }, getJobByIdHandler);

  fastify.post('/jobs/:id/retry', {
    onRequest: authMiddleware,
    schema: {
      tags: ['Jobs'],
      summary: 'Retry a DEAD job',
      security: securitySchemes,
      params: z.object({ id: z.uuid() }),
      response: {
        200: z.object({ success: z.literal(true), data: jobSchema }),
        400: z.object({ success: z.literal(false), message: z.string().optional(), errors: z.array(z.any()).optional() }),
        403: z.object({ success: z.literal(false), message: z.string() }),
        404: z.object({ success: z.literal(false), message: z.string() }),
      },
    },
  }, retryJobHandler);

  fastify.delete('/jobs/:id', {
    onRequest: authMiddleware,
    schema: {
      tags: ['Jobs'],
      summary: 'Cancel a PENDING job',
      security: securitySchemes,
      params: z.object({ id: z.uuid() }),
      response: {
        200: z.object({ success: z.literal(true), message: z.string(), data: jobSchema }),
        404: z.object({ success: z.literal(false), message: z.string() }),
      },
    },
  }, cancelJobHandler);
}

export default jobsRoutes;