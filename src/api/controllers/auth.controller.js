import logger from '../../utils/logger.js';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import pool  from '../../db/index.js';
import crypto from 'crypto';
import { issueTokens, revoke } from '../../utils/tokens.js';

const registerSchema = z.object({
  tenantName: z.string().min(3),
  email: z.string().email(),
  password: z.string().min(6),
});

export async function registerHandler(request, reply) {
  const client = await pool.connect();

  try {
    //  Validate input
    const { tenantName, email, password } =
      registerSchema.parse(request.body);
      // console.log('DEBUG password:', password, typeof password);

    //  Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    //  Start transaction
    await client.query('BEGIN');

    //  Insert tenant
    const tenantRes = await client.query(
      `INSERT INTO tenants (name)
       VALUES ($1)
       RETURNING id, name`,
      [tenantName]
    );

    const tenant = tenantRes.rows[0];

    //  Insert admin user
    const userRes = await client.query(
      `INSERT INTO users (email, password_hash, tenant_id, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, tenant_id, role`,
      [email, hashedPassword, tenant.id, 'ADMIN']
    );

    const user = userRes.rows[0];

    //  Commit
    await client.query('COMMIT');

    return reply.status(201).send({
      tenant,
      user,
    });

  } catch (err) {
    //  Rollback
    await client.query('ROLLBACK');

    if (err instanceof z.ZodError) {
      return reply.status(400).send({
        error: 'Validation failed',
        details: err.errors
      });
    }

    

    // Unique email error
    if (err.code === '23505') {
      return reply.status(409).send({
        error: 'Email already exists',
      });
    }

    logger.error({ err: err });

    return reply.status(400).send({
      error: err.message,
    });

  } finally {
    client.release(); 
  }
}

// login handler
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export async function loginHandler(request , reply) {
  
  try {
    const { email , password} = loginSchema.parse(request .body);
    const userRes = await pool.query(
      `SELECT id, email, password_hash, tenant_id, role
       FROM users
       WHERE email = $1`,
      [email]
    );

    if(userRes.rows.length === 0) {
      return reply.status(401).send({
        error: 'Invalid email or password',
      });
    }

    const user = userRes.rows[0];

    // compare password
    const isMatch = await bcrypt.compare(password , user.password_hash);

    if(!isMatch) {
      return reply.status(401).send({
        error: 'Invalid email or password',
      });
    }

    // generate JWT
    const payload = {
      userId: user.id ,
      // email : user.email, best practice to not include email in token payload
      tenantId : user.tenant_id,
      role : user.role,
    };

    const { accessToken, refreshToken } = issueTokens(request.server.jwt, payload);

    return reply.status(200).send({
      accessToken,
      refreshToken,
    });
  }
    catch (error) {
      if (error instanceof z.ZodError) {
        return reply.status(400).send({
          error: 'Validation failed',
          details: error.errors
        });
      }

      logger.error({ err: error });

      return reply.status(400).send({
        error: error.message,
      });
    }
    
}
export async function createApiKey(request, reply) {
  
  try {
    // 1. Ensure JWT-only access
    if (!request.userId) {
      return reply.code(401).send({
        error: 'This endpoint requires JWT authentication'
      });
    }

    // 2. Generate raw API key
    const rawKey = crypto.randomBytes(32).toString('hex');

    // 3. Hash the key
    const keyHash = crypto
      .createHash('sha256')
      .update(rawKey)
      .digest('hex');

    // 4. Get tenant + optional name
    const tenantId = request.tenantId;
    const { name } = request.body || {};

    // 5. Store in DB
    const result = await pool.query(
      `INSERT INTO api_keys (tenant_id, key_hash, name)
       VALUES ($1, $2, $3)
       RETURNING id, name`,
      [tenantId, keyHash, name || null]
    );

    const apiKey = result.rows[0];

    // 6. Return raw key ONCE
    return reply.status(201).send({
      id: apiKey.id,
      name: apiKey.name,
      key: rawKey,
      warning: 'Store this key securely. It will not be shown again.'
    });

  } catch (error) {
    logger.error({ err: error });

    return reply.status(500).send({
      error: 'Failed to create API key'
    });
  }
}

export async function logoutHandler(request, reply) {
  const { refreshToken } = request.body;

  if (!refreshToken) {
    return reply.code(400).send({
      error: 'Refresh token required'
    });
  }

  try {
    const decoded = request.server.jwt.verify(refreshToken);
    if (decoded.type !== 'refresh') {
      return reply.code(401).send({ error: 'Invalid or expired refresh token' });
    }
    await revoke(request.server.redis, decoded);

    //  4. Success response
    return reply.code(200).send({
      message: 'Logged out successfully'
    });

  } catch (_error) {
    return reply.code(401).send({
      error: 'Invalid or expired refresh token'
    });
  }
}

export async function refreshHandler(request, reply) {
  const { refreshToken } = request.body;

  if (!refreshToken) {
    return reply.code(400).send({
      error: 'Refresh token required'
    });
  }

  try {
    const decoded = request.server.jwt.verify(refreshToken);

    // only a refresh token, and only its first use
    if (decoded.type !== 'refresh' || !(await revoke(request.server.redis, decoded))) {
      return reply.code(401).send({ error: 'Invalid or expired refresh token' });
    }

    const { userId, tenantId, role } = decoded;
    const { accessToken: newAccessToken, refreshToken: newRefreshToken } =
      issueTokens(request.server.jwt, { userId, tenantId, role });

    //  6. Return new tokens
    return reply.send({
      accessToken: newAccessToken,
      refreshToken: newRefreshToken
    });

  } catch (_error) {
    return reply.code(401).send({
      error: 'Invalid or expired refresh token'
    });
  }
}