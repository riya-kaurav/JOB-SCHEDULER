import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test, expect, vi } from 'vitest';

test('API exits cleanly on SIGTERM', async () => {
  const child = spawn('node', ['src/server.js'], { env: { ...process.env, PORT: '3999' } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  await vi.waitFor(() => expect(out).toContain('Server running'), { timeout: 10_000 });
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  expect((await exited)[0]).toBe(0);
}, 20_000);
