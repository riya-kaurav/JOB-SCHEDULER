import request from 'supertest';
import { test, expect, vi } from 'vitest';
import { Worker } from 'bullmq';
import { buildApp } from '../../src/app.js';
import pool from '../../src/db/index.js';
import redis from '../../src/cache/redis.js';
import { jobQueue } from '../../src/services/queue.service.js';

test('retry while the old queue entry is still locked is not a 500', async () => {
  const app = buildApp({ testMode: true });
  await app.ready();
  await jobQueue.obliterate({ force: true });
  const user = { email: `lk${Date.now()}@example.com`, password: 'password123' };
  await request(app.server).post('/api/v1/auth/register').send({ ...user, tenantName: 'Lock Org' });
  const token = (await request(app.server).post('/api/v1/auth/login').send(user)).body.accessToken;
  const { id } = (await pool.query(
    `INSERT INTO jobs (tenant_id, name, type, status, priority)
     VALUES ($1, 'x', 'email', 'DEAD', 2) RETURNING id`, [app.jwt.decode(token).tenantId])).rows[0];
  let release;
  const connection = redis.duplicate({ maxRetriesPerRequest: null });
  const worker = new Worker('jobs', () => new Promise((r) => { release = r; }), { connection });
  await jobQueue.add('email', { dbJobId: id }, { jobId: id });
  await vi.waitFor(() => expect(release).toBeDefined());

  const res = await request(app.server)
    .post(`/api/v1/jobs/${id}/retry`).set('Authorization', `Bearer ${token}`);
  release();
  await worker.close();
  await connection.quit();
  await app.close();
  expect(res.status).toBe(200);
});
