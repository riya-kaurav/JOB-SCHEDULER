# Multi-tenant Job Scheduler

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
- JWT and API key auth, tenant isolation, daily job limit
- `Idempotency-Key` on job creation
- Retries with exponential backoff, dead-letter list, admin retry
- Leases with heartbeat, handler timeout, reconciler, graceful shutdown
- Structured logs, queue and per-tenant stats on `/metrics`

The `email` and `report` handlers are simulated; no real email is sent.

## Run locally

```bash
npm ci
cp .env.example .env   # fill in the values
docker compose up -d postgres redis
node src/db/migrate.js
npm run dev            # API on :3000
node src/worker/worker.js   # in a second terminal
```

Swagger UI: http://localhost:3000/docs (off in production unless `ENABLE_DOCS=true`).

Tests use a separate `jobscheduler_test` database configured in `.env.test`:

```bash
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
```

## Load test
WSL2, 8 vCPU, 9.7 GiB RAM, everything on one machine. 600 jobs that sleep 1s, concurrency 5 per worker, one run each.

| Workers | Jobs/s | Queue wait p95 | API p95 |
|---|---|---|---|
| 1 | 4.83 | 116.0s | 78ms |
| 2 | 9.63 | 56.6s | 75ms |
| 3 | 14.31 | 37.2s | 79ms |

The bottleneck was worker slots. With fairness on (1 worker, a 300-job tenant ahead of a 10-job tenant), the small tenant's p95 wait fell from 58.7s to 1.87s.

## Trade-offs
- **Fairness by backlog-ranked priority:** no idle slots, but approximate, and priority 1/2/3 is not strict.
- **Leases in PostgreSQL:** protect job state, but cannot undo an external side effect.
- **Stats from SQL:** one view across workers, at the cost of queries on each request.

## Limitations
Single server, no HTTPS, no automated or off-site backups.
