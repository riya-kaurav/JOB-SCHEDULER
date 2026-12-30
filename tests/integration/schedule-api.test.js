import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';

let app, token, id;
const url = '/api/v1/schedules';
const FIELDS = ['created_at', 'cron_expr', 'id', 'is_active', 'job_type',
  'last_run', 'next_run', 'payload', 'tenant_id'];
const call = (method, path, body) => {
  const req = request(app.server)[method](path).set('Authorization', `Bearer ${token}`);
  return body ? req.send(body) : req;
};

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `sch${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Sch Org' });
  token = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;
});
afterAll(async () => { await app.close(); });

test('create, list and update return every column', async () => {
  const made = await call('post', url, { job_type: 'email', payload: { a: 1 }, cron_expr: '0 9 * * 1' });
  expect(made.status).toBe(201);
  expect(Object.keys(made.body.data).sort()).toEqual(FIELDS);
  expect(made.body.data.payload).toEqual({ a: 1 });
  id = made.body.data.id;
  const list = await call('get', url);
  expect(Object.keys(list.body.data[0]).sort()).toEqual(FIELDS);
  const upd = await call('patch', `${url}/${id}`, { is_active: false });
  expect(upd.body.data).toMatchObject({ is_active: false, payload: { a: 1 } });
});
test.each([['post', ''], ['patch', 'ID']])('%s rejects a bad job_type', async (method, suffix) => {
  const path = suffix ? `${url}/${id}` : url;
  const res = await call(method, path, { job_type: 'nope', cron_expr: '* * * * *' });
  expect(res.status).toBe(400);
  expect(res.body.success).toBe(false);
  expect(JSON.stringify(res.body.errors[0].path)).toContain('job_type');
});
test('bad cron, unknown id, bad id, no token', async () => {
  const bad = await call('post', url, { job_type: 'email', cron_expr: 'xyz' });
  expect([bad.status, bad.body.message]).toEqual([400, 'Invalid cron expression']);
  const missing = `${url}/00000000-0000-0000-0000-000000000000`;
  expect((await call('patch', missing, { is_active: true })).status).toBe(404);
  expect((await call('patch', `${url}/abc`, {})).status).toBe(400);
  expect((await request(app.server).get(url)).status).toBe(401);
});

test('schedules are documented', () => {
  const paths = app.swagger().paths;
  const post = paths['/api/v1/schedules'].post;
  expect(post.requestBody).toBeDefined();
  expect(post.security).toHaveLength(2);
  expect(Object.keys(post.responses)).toEqual(expect.arrayContaining(['201', '400', '401']));
  expect(paths['/api/v1/schedules/{id}'].patch.parameters[0].name).toBe('id');
});
