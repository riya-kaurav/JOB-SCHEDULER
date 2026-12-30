import request from 'supertest';
import { test, expect } from 'vitest';
import { buildApp } from '../../src/app.js';

test.each([[undefined, 404], ['true', 200]])(
  'production /docs with ENABLE_DOCS=%s -> %i', async (flag, status) => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    if (flag) process.env.ENABLE_DOCS = flag;
    const app = buildApp({ testMode: true });
    await app.ready();
    const res = await request(app.server).get('/docs/json');
    process.env.NODE_ENV = before;
    delete process.env.ENABLE_DOCS;
    await app.close();
    expect(res.status).toBe(status);
  });
