import { randomUUID } from 'node:crypto';
import { test, expect, vi, afterAll } from 'vitest';
import redis from '../../src/cache/redis.js';
import { rateLimitMiddleware } from '../../src/middlewares/rateLimit.middleware.js';

async function tenantWithLimit(limit) {
  const id = randomUUID();
  await redis.set(`tenant:limit:${id}`, limit, 'EX', 60);
  return id;
}

async function hit(tenantId) {
  const request = { tenantId, log: { warn: vi.fn(), error: vi.fn() } };
  const reply = { code: vi.fn().mockReturnThis(), send: vi.fn() };
  await rateLimitMiddleware(request, reply);
  return { status: reply.code.mock.calls[0]?.[0], warn: request.log.warn };
}

afterAll(async () => { await redis.quit(); });

test('over the limit gets 429 without affecting another tenant', async () => {
  const a = await tenantWithLimit(2);
  const b = await tenantWithLimit(2);
  expect((await hit(a)).status).toBeUndefined();
  expect((await hit(a)).status).toBeUndefined();
  expect((await hit(a)).status).toBe(429);
  expect((await hit(b)).status).toBeUndefined();
});

test('only rejected requests are logged as rate limited', async () => {
  const a = await tenantWithLimit(1);
  expect((await hit(a)).warn).not.toHaveBeenCalled();
  expect((await hit(a)).warn).toHaveBeenCalledOnce();
});
