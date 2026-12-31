# Distributed Job Scheduler

Run one-off and cron jobs for many tenants, with retries, crash recovery and per-tenant fairness.

**Stack:** Node.js 20, Fastify, PostgreSQL 16, Redis 7, BullMQ, Zod, Vitest, Docker Compose, Nginx, GitHub Actions.

## Architecture

```mermaid
flowchart LR
  C[Client] --> N[Nginx] --> A[API]
  A --> P[(PostgreSQL)]
  A --> R[(Redis / BullMQ)]
  R --> W[Worker]
  W --> P
  W -->|scheduler and reconciler| R
```

PostgreSQL is the source of truth; Redis holds the queue.

## Features
- One-off, delayed and cron-scheduled jobs; cancel while pending
- JWT and API key auth, tenant isolation, daily job limit
- `Idempotency-Key` on job creation
- Retries with exponential backoff, dead-letter list, admin retry
- Leases with heartbeat, handler timeout, reconciler, graceful shutdown
- Structured logs, queue and per-tenant stats on `/metrics` (needs `Authorization: Bearer $METRICS_TOKEN`)

The `email` and `report` handlers are simulated; no real email is sent.

## Run locally

```bash
npm ci
cp .env.example .env   # set at least these:
#   DATABASE_URL=postgresql://postgres:db1234@localhost:5432/jobscheduler
#   REDIS_URL=redis://localhost:6379
#   JWT_SECRET=<long random string>
docker compose up -d postgres redis
node src/db/migrate.js
npm run dev            # API on :3000
node src/worker/worker.js   # in a second terminal
```

Swagger UI: http://localhost:3000/docs (off in production unless `ENABLE_DOCS=true`).

### Tests

Tests use their own database and Redis database 1. Create `.env.test`:

```
DATABASE_URL=postgresql://postgres:db1234@localhost:5432/jobscheduler_test
REDIS_URL=redis://localhost:6379/1
JWT_SECRET=<long random string>
NODE_ENV=test
```

```bash
docker compose exec postgres createdb -U postgres jobscheduler_test
DATABASE_URL=postgresql://postgres:db1234@localhost:5432/jobscheduler_test node src/db/migrate.js
npm run lint && npm test
```

## Production-style Compose
Create `.env.prod` with `POSTGRES_PASSWORD`, `JWT_SECRET`, `METRICS_TOKEN`, `JWT_EXPIRES_IN` and `JWT_REFRESH_EXPIRES_IN`, then:

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yaml up -d --build
```

Only port 80 is published. Migrations run before the API and worker start.

## Backup and restore

```bash
P="docker compose --env-file .env.prod -f docker-compose.prod.yaml"
$P exec -T postgres pg_dump -U postgres -Fc jobscheduler > backup.dump
$P exec -T postgres createdb -U postgres restore_test
$P exec -T postgres pg_restore -U postgres -d restore_test < backup.dump
$P exec -T postgres psql -U postgres -d restore_test -c "SELECT COUNT(*) FROM jobs"   # compare with the source
$P exec -T postgres dropdb -U postgres restore_test
```

## Load test
WSL2, 8 vCPU, 9.7 GiB RAM, everything on one machine. 600 jobs that sleep 1s, concurrency 5 per worker, one run each.

Before fairness was added:

| Workers | Jobs/s | Queue wait p95 | API p95 |
|---|---|---|---|
| 1 | 4.83 | 116.0s | 78ms |
| 2 | 9.63 | 56.6s | 75ms |
| 3 | 14.31 | 37.2s | 79ms |

The bottleneck was worker slots. With fairness on (1 worker, a 300-job tenant ahead of a 10-job tenant), the small tenant's p95 wait fell from 58.7s to 1.87s.

To reproduce (needs k6 and the local setup above): `bash loadtest/run.sh 1`

## Trade-offs
- **Fairness by backlog-ranked priority:** no idle slots, but approximate, and priority 1/2/3 is not strict.
- **Leases in PostgreSQL:** protect job state, but cannot undo an external side effect.
- **Stats from SQL:** one view across workers, at the cost of queries on each request.

## Limitations
- Execution is at-least-once. An external side effect, such as a real email, could repeat.
- Fairness rank is fixed at enqueue time, so a steady stream of small jobs can delay a large tenant.
- Load test handlers only sleep, so the numbers don't predict CPU or network heavy work.
- Reusing an old refresh token is rejected, but other tokens from that login stay valid.
- Single server, no HTTPS, no automated or off-site backups.
