import { test, expect, vi } from 'vitest';
import pool from '../../src/db/index.js';
import { lines } from '../../src/utils/logger.js';
import { processJob } from '../../src/worker/processor.js';

vi.mock('../../src/utils/logger.js', async () => {
  const { default: pino } = await import('pino');
  const lines = [];
  return { default: pino({}, { write: (s) => lines.push(s) }), lines };
});

test('job logs carry ids and never the payload', async () => {
  const spy = vi.spyOn(console, 'log');
  const { rows } = await pool.query(
    "INSERT INTO jobs (name, type, status) VALUES ('g', 'email', 'PENDING') RETURNING id");
  const id = rows[0].id;
  await processJob({ name: 'email', attemptsMade: 0,
    data: { dbJobId: id, tenantId: 't-1', payload: { secret: 's3cr3t' } } });
  expect(JSON.stringify([spy.mock.calls, lines])).not.toContain('s3cr3t');
  expect(lines.map((l) => JSON.parse(l))).toContainEqual(
    expect.objectContaining({ jobId: id, tenantId: 't-1' }));
});
