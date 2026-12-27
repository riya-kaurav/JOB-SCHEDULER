import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';

let app, userToken;
const metrics = (token) => {
  const req = request(app.server).get('/metrics');
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

beforeAll(async () => {
  process.env.METRICS_TOKEN = 'test-metrics-token';
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `met${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Met Org' });
  userToken = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;
});
afterAll(async () => { await app.close(); });

test('no token -> 401', async () => expect((await metrics()).status).toBe(401));
test('tenant token -> 401', async () => expect((await metrics(userToken)).status).toBe(401));
test('operator token -> 200', async () => expect((await metrics('test-metrics-token')).status).toBe(200));
