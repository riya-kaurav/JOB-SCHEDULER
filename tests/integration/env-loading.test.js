import { test, expect } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';

const url = (file) => pathToFileURL(path.resolve(file)).href;

test('app loads .env before creating the DB pool', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-'));
  fs.writeFileSync(path.join(dir, '.env'), 'DATABASE_URL=postgresql://u:p@localhost:5432/envcheck\n');
  const env = { ...process.env };
  delete env.DATABASE_URL;

  const script = `
    await import('${url('src/app.js')}');
    const { default: pool } = await import('${url('src/db/index.js')}');
    console.log('URL=' + pool.options.connectionString);
    process.exit(0);`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script],
    { cwd: dir, env, encoding: 'utf8', timeout: 10000 });

  expect(out).toContain('envcheck');
});

test('worker loads env first', () => {
  const firstLine = fs.readFileSync('src/worker/worker.js', 'utf8').split('\n')[0];
  expect(firstLine).toBe("import 'dotenv/config';");
});
