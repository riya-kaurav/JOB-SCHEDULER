import request from 'supertest';
import { test, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';

let app;
beforeAll(async () => { app = buildApp({ testMode: true }); await app.ready(); });
afterAll(async () => { await app.close(); });

test('job creation documents the header, 401 and 429', () => {
  const { paths } = app.swagger();
  const post = paths['/api/v1/jobs'].post;
  expect(post.parameters.map((p) => p.name)).toContain('idempotency-key');
  expect(Object.keys(post.responses)).toEqual(expect.arrayContaining(['401', '429']));
  expect(Object.keys(paths['/api/v1/jobs'].get.responses)).toContain('401');
});
test('401 body is not stripped', async () => {
  const res = await request(app.server).get('/api/v1/jobs');
  expect(res.status).toBe(401);
  expect(Object.keys(res.body).length).toBeGreaterThan(0);
});

test('health and metrics are documented and health still works', async () => {
  const { paths } = app.swagger();
  expect(Object.keys(paths['/health'].get.responses)).toEqual(expect.arrayContaining(['200', '503']));
  expect(paths['/metrics'].get.security).toEqual([{ metricsToken: [] }]);
  const res = await request(app.server).get('/health');
  expect(res.body.services.database.status).toBe('ok');
});
