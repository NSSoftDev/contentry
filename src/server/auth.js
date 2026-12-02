/**
 * Server-side auth adapter for CmsService (Node.js only).
 *   • passwords: scrypt with a random salt, compared in constant time;
 *   • tokens: base64url(JSON{ sub, exp }) + "." + HMAC-SHA256 signature.
 */
import { scryptSync, randomBytes, timingSafeEqual, createHmac } from 'node:crypto';

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPasswordSync(password, stored) {
  const [alg, n, salt, hash] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(String(password), Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: 8, p: 1 });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const sign = (secret, data) => createHmac('sha256', secret).update(data).digest('base64url');

export function createAuth(secret, ttlSec = 7 * 24 * 3600) {
  if (!secret || secret.length < 16) throw new Error('TOKEN_SECRET must be at least 16 characters');
  return {
    verifyPassword: async (password, stored) => verifyPasswordSync(password, stored),
    issueToken: async (userId) => {
      const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + ttlSec })).toString('base64url');
      return `${payload}.${sign(secret, payload)}`;
    },
    verifyToken: async (token) => {
      const [payload, sig] = String(token || '').split('.');
      if (!payload || !sig) return null;
      const expected = Buffer.from(sign(secret, payload));
      const given = Buffer.from(sig);
      if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
      try {
        const { sub, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        return typeof sub === 'string' && exp * 1000 > Date.now() ? sub : null;
      } catch {
        return null;
      }
    },
  };
}
