import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';

let app, tokenA, tokenB;
async function login(email) {
  const creds = { email, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ tenantName: email, ...creds });
  return (await request(app.server).post('/api/v1/auth/login').send(creds)).body.accessToken;
}
const create = (token, key, name = 'x') => request(app.server).post('/api/v1/jobs')
  .set('Authorization', `Bearer ${token}`).set('Idempotency-Key', key)
  .send({ name, type: 'email', payload: {} });

beforeAll(async () => {
  app = buildApp();
  await app.ready();
  await pool.query('TRUNCATE tenants, users, api_keys, jobs, job_executions CASCADE');
  tokenA = await login('a@example.com');
  tokenB = await login('b@example.com');
});
afterAll(async () => { await app.close(); });

test('retry returns the same job; a different body is 422', async () => {
  const first = await create(tokenA, 'k1');
  const again = await create(tokenA, 'k1');
  expect([first.status, again.status]).toEqual([201, 200]);
  expect(again.body.data.id).toBe(first.body.data.id);
  expect((await create(tokenA, 'k1', 'other')).status).toBe(422);
});
test('parallel requests create one job', async () => {
  const all = await Promise.all([1, 2, 3, 4, 5].map(() => create(tokenA, 'k2')));
  expect(new Set(all.map((r) => r.body.data?.id)).size).toBe(1);
});
test('keys are scoped to the tenant', async () => {
  await create(tokenA, 'k3');
  expect((await create(tokenB, 'k3')).status).toBe(201);
});
