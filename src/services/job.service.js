import { createHash } from 'node:crypto';

export async function insertJob(db, columns, fields, tenantId, key) {
  const { name, type, payload = null, priority, scheduled_at = null } = fields;
  const hash = key && createHash('sha256')
    .update(JSON.stringify([name, type, payload, priority, scheduled_at])).digest('hex');
  const inserted = await db.query(
    `INSERT INTO jobs (name, type, payload, priority, scheduled_at, status, tenant_id, idempotency_key, request_hash)
     VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7, $8)
     ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
     RETURNING ${columns}`,
    [name, type, payload, priority, scheduled_at, tenantId, key, hash]);
  if (inserted.rows[0]) return { job: inserted.rows[0], created: true };

  const { rows } = await db.query(
    `SELECT ${columns}, request_hash FROM jobs WHERE tenant_id = $1 AND idempotency_key = $2`,
    [tenantId, key]);
  const { request_hash, ...job } = rows[0];
  return { job, created: false, mismatch: request_hash !== hash };
}
