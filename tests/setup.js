import dotenv from 'dotenv';

dotenv.config({ path: '.env.test' });

const url = process.env.DATABASE_URL;
const dbName = url ? new URL(url).pathname.slice(1) : '';

if (!dbName.endsWith('_test')) {
  throw new Error(`Refusing to run tests: database "${dbName}" does not end in _test`);
}
