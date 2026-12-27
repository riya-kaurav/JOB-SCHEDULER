import request from 'supertest';
import { describe, test, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';

let app, token, jobId;
const when = '2030-01-01T00:00:00.000Z';
const auth = (req) => req.set('Authorization', `Bearer ${token}`);

beforeAll(async () => { app = buildApp({ testMode: true }); await app.ready(); });
afterAll(async () => { await app.close(); });

beforeEach(async () => {
  await pool.query('TRUNCATE TABLE job_executions, jobs, api_keys, users, tenants CASCADE');
  const user = { email: 'dates@example.com', password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Dates Org' });
  token = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;

  const { rows } = await pool.query(
    `INSERT INTO jobs (name, type, payload, priority, scheduled_at, status, tenant_id)
     SELECT 'seeded', 'email', '{}', 2, $1, 'PENDING', id FROM tenants RETURNING id`,
    [when]
  );
  jobId = rows[0].id;
});

describe('job responses serialize dates', () => {
  test('create', async () => {
    const res = await auth(request(app.server).post('/api/v1/jobs'))
      .send({ name: 'new', type: 'email', scheduled_at: when });
    expect(res.status).toBe(201);
    expect(res.body.data.scheduled_at).toBe(when);
  });

  test('list', async () => {
    const res = await auth(request(app.server).get('/api/v1/jobs'));
    expect(res.status).toBe(200);
    expect(res.body.data[0].scheduled_at).toBe(when);
  });

  test('get by id', async () => {
    const res = await auth(request(app.server).get(`/api/v1/jobs/${jobId}`));
    expect(res.status).toBe(200);
    expect(res.body.data.scheduled_at).toBe(when);
  });

  test('cancel', async () => {
    const res = await auth(request(app.server).delete(`/api/v1/jobs/${jobId}`));
    expect(res.status).toBe(200);
    expect(res.body.data.scheduled_at).toBe(when);
  });
});

test('get by id serializes execution dates', async () => {
  await pool.query(
    `INSERT INTO job_executions (job_id, attempt, status, duration_ms, executed_at)
     VALUES ($1, 1, 'success', 5, $2)`,
    [jobId, when]
  );
  const res = await auth(request(app.server).get(`/api/v1/jobs/${jobId}`));
  expect(res.status).toBe(200);
  expect(res.body.data.executions[0].executed_at).toBe(when);
});

test('OpenAPI documents dates as strings', () => {
  const ok = app.swagger().paths['/api/v1/jobs'].get.responses['200'];
  const item = ok.content['application/json'].schema.properties.data.items;
  expect(item.properties.created_at.type).toBe('string');
});
