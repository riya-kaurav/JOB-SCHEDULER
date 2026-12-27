import { z } from 'zod';
import {
  registerHandler, loginHandler, createApiKey, logoutHandler, refreshHandler,
} from '../controllers/auth.controller.js';
import authMiddleware from '../../middlewares/auth.middleware.js';

// controller errors, or validation errors from the global handler
const badRequest = z.union([
  z.object({ error: z.string() }),
  z.object({ success: z.literal(false), errors: z.array(z.any()) }),
]);

async function authRoutes(fastify, _options) {
  fastify.post('/register', {
    schema: {
      tags: ['Auth'],
      summary: 'Register a new tenant + admin user',
      body: z.object({
        tenantName: z.string().min(3),
        email: z.string().email(),
        password: z.string().min(6),
      }),
      response: {
        201: z.object({
          tenant: z.object({ id: z.string(), name: z.string() }),
          user: z.object({
            id: z.string(), email: z.string(), tenant_id: z.string(), role: z.string(),
          }),
        }),
        400: badRequest,
        409: z.object({ error: z.string() }),
      },
    },
  }, registerHandler);

  fastify.post('/login', {
    schema: {
      tags: ['Auth'],
      summary: 'Log in and receive access + refresh tokens',
      body: z.object({
        email: z.string().email(),
        password: z.string().min(6),
      }),
      response: {
        200: z.object({ accessToken: z.string(), refreshToken: z.string() }),
        400: badRequest,
        401: z.object({ error: z.string() }),
      },
    },
  }, loginHandler);

  fastify.post('/api-keys', {
    onRequest: authMiddleware,
    schema: {
      tags: ['Auth'],
      summary: 'Create an API key for the tenant (JWT auth only)',
      security: [{ bearerAuth: [] }],
      body: z.object({ name: z.string().optional() }),
      response: {
        201: z.object({
          id: z.string(), name: z.string().nullable(),
          key: z.string(), warning: z.string(),
        }),
        401: z.object({ error: z.string() }),
        500: z.object({ error: z.string() }),
      },
    },
  }, createApiKey);

  fastify.post('/logout', {
    onRequest: authMiddleware,
    schema: {
      tags: ['Auth'],
      summary: 'Log out (blacklist refresh token)',
      security: [{ bearerAuth: [] }],
      body: z.object({ refreshToken: z.string() }),
      response: {
        200: z.object({ message: z.string() }),
        400: badRequest,
        401: z.object({ error: z.string() }),
      },
    },
  }, logoutHandler);

  fastify.post('/refresh', {
    schema: {
      tags: ['Auth'],
      summary: 'Exchange a valid refresh token for a new token pair',
      body: z.object({ refreshToken: z.string() }),
      response: {
        200: z.object({ accessToken: z.string(), refreshToken: z.string() }),
        400: badRequest,
        401: z.object({ error: z.string() }),
      },
    },
  }, refreshHandler);
}

export default authRoutes;