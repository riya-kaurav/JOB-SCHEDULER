import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import { jobQueue } from '../../src/services/queue.service.js';

let app, token;
const auth = (req) => req.set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  app = buildApp({ testMode: true });
  await app.ready();
  const user = { email: `cancel${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Cancel Org' });
  token = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;
});
afterAll(async () => { await app.close(); });

test('cancel removes the job from the queue', async () => {
  const created = await auth(request(app.server).post('/api/v1/jobs'))
    .send({ name: 'later', type: 'email', scheduled_at: '2030-01-01T00:00:00.000Z' });
  const { id } = created.body.data;
  expect(await jobQueue.getJob(id)).toBeDefined();

  const res = await auth(request(app.server).delete(`/api/v1/jobs/${id}`));
  expect(res.status).toBe(200);
  expect(await jobQueue.getJob(id)).toBeUndefined();
});
