import request from 'supertest';
import { test, expect, beforeAll, afterAll, vi } from 'vitest';
import { buildApp } from '../../src/app.js';

let app;
const post = (url) => request(app.server).post(`/api/v1/auth${url}`);
const refresh = (refreshToken) => post('/refresh').send({ refreshToken });

async function newSession() {
  const user = { email: `tok${Date.now()}${Math.random()}@example.com`, password: 'password123' };
  await post('/register').send({ ...user, tenantName: 'Token Org' });
  return (await post('/login').send(user)).body;
}

beforeAll(async () => { app = buildApp({ testMode: true }); await app.ready(); });
afterAll(async () => { vi.useRealTimers(); await app.close(); });

test('refresh token cannot be used as access token', async () => {
  const { refreshToken } = await newSession();
  const res = await request(app.server).get('/api/v1/jobs')
    .set('Authorization', `Bearer ${refreshToken}`);
  expect(res.status).toBe(401);
});

test('access token cannot be used to refresh', async () => {
  const { accessToken } = await newSession();
  expect((await refresh(accessToken)).status).toBe(401);
});

test('same refresh token in parallel succeeds only once', async () => {
  const { refreshToken } = await newSession();
  const results = await Promise.all(Array.from({ length: 5 }, () => refresh(refreshToken)));
  expect(results.filter((r) => r.status === 200)).toHaveLength(1);
});

test('rotation in the same second returns a usable new token', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); // freeze the clock
  const { refreshToken } = await newSession();
  const next = (await refresh(refreshToken)).body.refreshToken;
  expect(next).not.toBe(refreshToken);
  expect((await refresh(next)).status).toBe(200);
  vi.useRealTimers();
});
