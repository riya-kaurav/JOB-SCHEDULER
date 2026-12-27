import crypto from 'crypto';

export function issueTokens(jwt, payload) {
  const sign = (type, expiresIn) =>
    jwt.sign({ ...payload, type, jti: crypto.randomUUID() }, { expiresIn });

  return {
    accessToken: sign('access', process.env.JWT_EXPIRES_IN || '15m'),
    refreshToken: sign('refresh', process.env.JWT_REFRESH_EXPIRES_IN || '7d'),
  };
}

// Atomic: true only for the first caller to revoke this token
export async function revoke(redis, { jti, exp }) {
  const ttl = Math.max(exp - Math.floor(Date.now() / 1000), 1);
  return (await redis.set(`blacklist:${jti}`, '1', 'EX', ttl, 'NX')) === 'OK';
}
