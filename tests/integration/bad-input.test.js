import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';

let app, token;
const call = (method, url) =>
  request(app.server)[method](url).set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `bad${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Bad Org' });
  token = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;
});
afterAll(async () => { await app.close(); });

test('bad schedule body explains why', async () => {
  const res = await call('post', '/api/v1/schedules').send({});
  expect(res.status).toBe(400);
  expect(res.body.errors?.length).toBeGreaterThan(0);
});

test.each([
  ['get', '/api/v1/jobs/abc'],
  ['delete', '/api/v1/jobs/abc'],
  ['post', '/api/v1/jobs/abc/retry'],
  ['patch', '/api/v1/schedules/abc'],
])('%s %s -> 400', async (method, url) => {
  expect((await call(method, url).send({})).status).toBe(400);
});
