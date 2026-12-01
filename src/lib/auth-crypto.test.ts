import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAccessToken,
  hashPassword,
  verifyAccessToken,
  verifyPassword,
} from './auth-crypto.ts';

test('hashPassword produces salted scrypt hash that verifies correct password only', () => {
  const hash1 = hashPassword('MySecret123!');
  const hash2 = hashPassword('MySecret123!');

  assert.notEqual(hash1, 'MySecret123!');
  assert.notEqual(hash1, hash2);
  assert.equal(verifyPassword('MySecret123!', hash1), true);
  assert.equal(verifyPassword('WrongPassword', hash1), false);
  assert.equal(verifyPassword('MySecret123!', 'malformed-hash'), false);
});

test('createAccessToken and verifyAccessToken round-trip userId and reject tampering', () => {
  const token = createAccessToken(42);
  const verified = verifyAccessToken(token);
  assert.deepEqual(verified, { userId: 42 });

  const tampered = `${token.slice(0, -2)}xx`;
  assert.equal(verifyAccessToken(tampered), null);
  assert.equal(verifyAccessToken('not.a.valid.jwt'), null);
});
