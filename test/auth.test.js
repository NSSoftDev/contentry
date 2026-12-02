import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPasswordSync, createAuth } from '../src/server/auth.js';

test('scrypt password hashes verify only the right password', () => {
  const h = hashPassword('contentry-demo');
  assert.match(h, /^scrypt\$16384\$/);
  assert.equal(verifyPasswordSync('contentry-demo', h), true);
  assert.equal(verifyPasswordSync('wrong', h), false);
  assert.notEqual(hashPassword('x'), hashPassword('x'), 'salted');
});

test('tokens are signed and tamper-proof', async () => {
  const auth = createAuth('test-secret-0123456789');
  const t = await auth.issueToken('u_elena');
  assert.equal(await auth.verifyToken(t), 'u_elena');
  const [p, s] = t.split('.');
  const forged = `${Buffer.from(JSON.stringify({ sub: 'u_admin', exp: 9e9 })).toString('base64url')}.${s}`;
  assert.equal(await auth.verifyToken(forged), null);
  assert.equal(await auth.verifyToken(`${p}.AAAA`), null);
  assert.equal(await createAuth('another-secret-000000').verifyToken(t), null);
  assert.throws(() => createAuth('short'), /16/);
});
