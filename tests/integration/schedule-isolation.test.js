import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';

let app, a, b, id;
const http = () => request(app.server);
const as = (token, req) => req.set('Authorization', `Bearer ${token}`);

async function login(name) {
  const user = { email: `${name}${Date.now()}@example.com`, password: 'password123' };
  await http().post('/api/v1/auth/register').send({ ...user, tenantName: `Org ${name}` });
  return (await http().post('/api/v1/auth/login').send(user)).body.accessToken;
}

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  a = await login('scha');
  b = await login('schb');
  const res = await as(a, http().post('/api/v1/schedules'))
    .send({ job_type: 'email', cron_expr: '0 9 * * 1' });
  id = res.body.data.id;
});
afterAll(async () => { await app.close(); });

test('A sees its own schedule', async () => {
  const res = await as(a, http().get('/api/v1/schedules'));
  expect(res.body.data.map((s) => s.id)).toContain(id);
});
test('B list is empty', async () => {
  expect((await as(b, http().get('/api/v1/schedules'))).body.data).toEqual([]);
});
test('B cannot update A schedule', async () => {
  const res = await as(b, http().patch(`/api/v1/schedules/${id}`)).send({ is_active: false });
  expect(res.status).toBe(404);
});
