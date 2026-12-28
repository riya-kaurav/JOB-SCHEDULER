import dotenv from 'dotenv';

dotenv.config({ path: '.env.test' });

const url = process.env.DATABASE_URL;
const dbName = url ? new URL(url).pathname.slice(1) : '';

if (!dbName.endsWith('_test')) {
  throw new Error(`Refusing to run tests: database "${dbName}" does not end in _test`);
}

// Tests must not share the dev queue (database 0)
const redisDb = new URL(process.env.REDIS_URL).pathname.slice(1);
if (redisDb !== '1') {
  throw new Error(`Refusing to run tests: Redis database must be 1, got "${redisDb || '0'}"`);
}
