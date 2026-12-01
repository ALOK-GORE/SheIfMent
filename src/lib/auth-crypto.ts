import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const DEFAULT_TOKEN_TTL_SECONDS = 60 * 60; // 60 minutes

// Use environment secret when configured; otherwise generate an ephemeral random secret per server process
const RUNTIME_JWT_SECRET =
  process.env.JWT_SECRET_KEY?.trim() || crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(plainPassword, salt, expectedBuf.length);
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function signHmac(data: string): string {
  return crypto.createHmac('sha256', RUNTIME_JWT_SECRET).update(data).digest('base64url');
}

export function createAccessToken(userId: number): string {
  const ttlMinutes = Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES);
  const ttlSeconds =
    Number.isFinite(ttlMinutes) && ttlMinutes > 0 ? Math.floor(ttlMinutes * 60) : DEFAULT_TOKEN_TTL_SECONDS;
  const nowSec = Math.floor(Date.now() / 1000);

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: String(userId),
      iat: nowSec,
      exp: nowSec + ttlSeconds,
    })
  );
  const signature = signHmac(`${header}.${payload}`);
  return `${header}.${payload}.${signature}`;
}

export function verifyAccessToken(token: string): { userId: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) {
    return null;
  }

  const expectedSig = signHmac(`${header}.${payload}`);
  const actualBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof decoded.exp !== 'number' || decoded.exp <= nowSec) {
      return null;
    }
    const userId = Number(decoded.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      return null;
    }
    return { userId };
  } catch {
    return null;
  }
}
