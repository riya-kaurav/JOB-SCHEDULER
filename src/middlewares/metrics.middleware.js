import crypto from 'crypto';

const hash = (s) => crypto.createHash('sha256').update(s).digest();

export async function metricsAuth(request, reply) {
  const expected = process.env.METRICS_TOKEN;
  const given = request.headers.authorization ?? '';

  // no token configured = nobody gets in
  if (!expected || !crypto.timingSafeEqual(hash(given), hash(`Bearer ${expected}`))) {
    return reply.code(401).send({ error: 'Unauthorized' });
  }
}
