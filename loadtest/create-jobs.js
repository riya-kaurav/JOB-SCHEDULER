import http from 'k6/http';
import { check } from 'k6';
const BASE = 'http://localhost:3000/api/v1';
const json = { 'Content-Type': 'application/json' };
export const options = {
  scenarios: { create: { executor: 'shared-iterations', vus: Math.min(20, Number(__ENV.ITER || 600)), iterations: Number(__ENV.ITER || 600) } },
  summaryTrendStats: ['avg', 'p(95)', 'p(99)', 'max'],
};
export function setup() {
  const body = JSON.stringify({ email: __ENV.EMAIL, password: 'password123' });
  return http.post(`${BASE}/auth/login`, body, { headers: json }).json('accessToken');
}
export default function (token) {
  const res = http.post(`${BASE}/jobs`, JSON.stringify({ name: 'load', type: 'email' }),
    { headers: { ...json, Authorization: `Bearer ${token}` } });
  check(res, { created: (r) => r.status === 201 });
}
