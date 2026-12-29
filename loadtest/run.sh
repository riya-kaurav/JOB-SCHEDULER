#!/usr/bin/env bash
set -euo pipefail
N=$1
export NODE_ENV=production REDIS_URL=redis://localhost:6379
export DATABASE_URL=postgresql://postgres:db1234@localhost:5432/jobscheduler
q() { docker compose exec -T postgres psql -U postgres -d jobscheduler -tA -c "$1" 2>/dev/null; }
echo "pending before run: $(q "SELECT COUNT(*) FROM jobs WHERE status IN ('PENDING','RUNNING')")"
trap 'kill $(jobs -p) 2>/dev/null; wait' EXIT
node src/server.js > /tmp/api.log 2>&1 &
for i in $(seq "$N"); do node src/worker/worker.js > /tmp/worker$i.log 2>&1 & done
until curl -sf localhost:3000/health >/dev/null; do sleep 1; done
EMAIL="load$(date +%s)@example.com"
curl -sf localhost:3000/api/v1/auth/register -H 'Content-Type: application/json' \
  -d "{\"tenantName\":\"$EMAIL\",\"email\":\"$EMAIL\",\"password\":\"password123\"}" >/dev/null
T=$(q "SELECT tenant_id FROM users WHERE email='$EMAIL'")
q "UPDATE tenants SET daily_limit=100000 WHERE id='$T'" >/dev/null
k6 run -q -e EMAIL="$EMAIL" loadtest/create-jobs.js 2>&1 | grep -E "http_req_duration|http_req_failed|checks_succeeded"
sleep 10; ps -C node -o pid,%cpu,rss,args; docker stats --no-stream
for i in $(seq 180); do
  [ "$(q "SELECT COUNT(*) FROM jobs WHERE tenant_id='$T' AND status NOT IN ('COMPLETED','DEAD')")" = 0 ] && break
  sleep 2
done
echo "workers=$N | completed|jobs_per_s|wait_p95|wait_p99|run_p95|run_p99"
q "SELECT COUNT(*) FILTER (WHERE j.status='COMPLETED'),
  round((COUNT(*)/EXTRACT(EPOCH FROM MAX(j.completed_at)-MIN(j.created_at)))::numeric,2),
  percentile_cont(0.95) WITHIN GROUP (ORDER BY e.wait_ms), percentile_cont(0.99) WITHIN GROUP (ORDER BY e.wait_ms),
  percentile_cont(0.95) WITHIN GROUP (ORDER BY e.duration_ms), percentile_cont(0.99) WITHIN GROUP (ORDER BY e.duration_ms)
  FROM jobs j JOIN job_executions e ON e.job_id=j.id WHERE j.tenant_id='$T'"
