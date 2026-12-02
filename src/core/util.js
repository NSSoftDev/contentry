/**
 * Helpers that work the same in Node.js (20+) and in the browser: ids and HMAC via Web Crypto.
 */

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Random id like "k3v9x0q2m7ab" (base36, 12 chars ≈ 62 bits). */
export function newId(prefix = '') {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let id = '';
  for (const b of bytes) id += ALPHABET[b % 36];
  return prefix + id;
}

/** Random secret / token, hex. */
export function randomHex(bytes = 24) {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** HMAC-SHA256 of `message` with `secret`, hex encoded (Web Crypto). */
export async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class NotFoundError extends Error {
  constructor(message = 'Не найдено') {
    super(message);
    this.name = 'NotFoundError';
  }
}
export class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConflictError';
  }
}
export class AuthError extends Error {
  constructor(message = 'Требуется вход') {
    super(message);
    this.name = 'AuthError';
  }
}
export class ForbiddenError extends Error {
  constructor(message = 'Недостаточно прав') {
    super(message);
    this.name = 'ForbiddenError';
  }
}
