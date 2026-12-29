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
S=$(date +%s); BIG=big$S@example.com; SMALL=small$S@example.com
for E in $BIG $SMALL; do
  curl -sf localhost:3000/api/v1/auth/register -H 'Content-Type: application/json' \
    -d "{\"tenantName\":\"$E\",\"email\":\"$E\",\"password\":\"password123\"}" >/dev/null
  q "UPDATE tenants SET daily_limit=100000 WHERE id=(SELECT tenant_id FROM users WHERE email='$E')" >/dev/null
done
k6 run -q -e EMAIL=$BIG -e ITER=300 loadtest/create-jobs.js >/dev/null 2>&1
k6 run -q -e EMAIL=$SMALL -e ITER=10 loadtest/create-jobs.js >/dev/null 2>&1
FROM="FROM jobs j JOIN users u ON u.tenant_id=j.tenant_id WHERE u.email IN ('$BIG','$SMALL')"
for i in $(seq 90); do
  [ "$(q "SELECT COUNT(*) $FROM AND j.status NOT IN ('COMPLETED','DEAD')")" = 0 ] && break
  sleep 2
done
q "SELECT split_part(u.email,'@',1), COUNT(*), percentile_cont(0.95) WITHIN GROUP (ORDER BY e.wait_ms)
  FROM jobs j JOIN users u ON u.tenant_id=j.tenant_id JOIN job_executions e ON e.job_id=j.id
  WHERE u.email IN ('$BIG','$SMALL') GROUP BY 1"
