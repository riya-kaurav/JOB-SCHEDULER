import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';

let app, a, b, apiKeyB, pending, dead;
const http = () => request(app.server);
const asB = (req) => req.set('Authorization', `Bearer ${b}`);

async function login(name) {
  const user = { email: `${name}${Date.now()}@example.com`, password: 'password123' };
  await http().post('/api/v1/auth/register').send({ ...user, tenantName: `Org ${name}` });
  return (await http().post('/api/v1/auth/login').send(user)).body.accessToken;
}

async function seed(status) {
  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, status, tenant_id) VALUES ('a', 'email', $1, $2) RETURNING id`,
    [status, app.jwt.decode(a).tenantId]
  );
  return rows[0].id;
}

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  a = await login('isoa');
  b = await login('isob');
  apiKeyB = (await asB(http().post('/api/v1/auth/api-keys')).send({})).body.key;
  pending = await seed('PENDING');
  dead = await seed('DEAD');
});
afterAll(async () => { await app.close(); });

test('B cannot read A job', async () => {
  expect((await asB(http().get(`/api/v1/jobs/${pending}`))).status).toBe(404);
});
test('B list is empty', async () => {
  expect((await asB(http().get('/api/v1/jobs'))).body.data).toEqual([]);
});
test('B dead-letter is empty', async () => {
  expect((await asB(http().get('/api/v1/jobs/dead-letter'))).body.data).toEqual([]);
});
test('B cannot cancel A job', async () => {
  expect((await asB(http().delete(`/api/v1/jobs/${pending}`))).status).toBe(404);
});
test('B cannot retry A job', async () => {
  expect((await asB(http().post(`/api/v1/jobs/${dead}/retry`))).status).toBe(404);
});
test('B API key cannot read A job', async () => {
  const res = await http().get(`/api/v1/jobs/${pending}`).set('x-api-key', apiKeyB);
  expect(res.status).toBe(404);
});
