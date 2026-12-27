import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';

let app, token;

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `err${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Err Org' });
  token = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;
});
afterAll(async () => { await app.close(); });

test('no token + bad body -> 401', async () => {
  const res = await request(app.server).post('/api/v1/jobs').send({});
  expect(res.status).toBe(401);
});

test('valid token + bad body -> 400', async () => {
  const res = await request(app.server).post('/api/v1/jobs')
    .set('Authorization', `Bearer ${token}`).send({});
  expect(res.status).toBe(400);
  expect(res.body.success).toBe(false);
});

test('auth route + bad body -> 400', async () => {
  const res = await request(app.server).post('/api/v1/auth/login').send({});
  expect(res.status).toBe(400);
  expect(res.body.success).toBe(false);
});

test('valid token + broken JSON -> 400', async () => {
  const res = await request(app.server).post('/api/v1/jobs')
    .set('Authorization', `Bearer ${token}`)
    .set('Content-Type', 'application/json').send('{bad');
  expect(res.status).toBe(400);
});
