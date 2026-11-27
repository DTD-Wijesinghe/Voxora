import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
  revokeToken,
  generateUserId,
} from './authentication.js';

describe('Password hashing', () => {
  it('generates a password hash', async () => {
    const hash = await hashPassword('SecurePass123');

    assert.ok(hash);
    assert.notEqual(hash, 'SecurePass123');
    assert.ok(hash.includes(':'));
  });

  it('generates different hashes for the same password', async () => {
    const hash1 = await hashPassword('SecurePass123');
    const hash2 = await hashPassword('SecurePass123');

    assert.notEqual(hash1, hash2);
  });

  it('verifies the correct password', async () => {
    const hash = await hashPassword('SecurePass123');

    assert.equal(
      await verifyPassword('SecurePass123', hash),
      true,
    );
  });

  it('rejects an incorrect password', async () => {
    const hash = await hashPassword('SecurePass123');

    assert.equal(
      await verifyPassword('WrongPassword123', hash),
      false,
    );
  });

  it('rejects a malformed password hash', async () => {
    assert.equal(
      await verifyPassword('SecurePass123', 'invalid-hash'),
      false,
    );
  });

  it('rejects passwords shorter than 8 characters', async () => {
    await assert.rejects(
      hashPassword('short'),
      /Password must contain/,
    );
  });
});

describe('Authentication tokens', () => {
  it('generates a valid authentication token', () => {
    const userId = generateUserId();

    const token = generateToken(userId, 'attendee');

    assert.ok(token);
    assert.equal(token.length, 64);
  });

  it('verifies a valid token', () => {
    const userId = generateUserId();

    const token = generateToken(userId, 'organizer');

    const user = verifyToken(token);

    assert.ok(user);
    assert.equal(user.userId, userId);
    assert.equal(user.role, 'organizer');
  });

  it('rejects an invalid token', () => {
    assert.equal(
      verifyToken('invalid-token'),
      null,
    );
  });

  it('revokes an authentication token', () => {
    const token = generateToken(
      generateUserId(),
      'attendee',
    );

    revokeToken(token);

    assert.equal(verifyToken(token), null);
  });
});

describe('User ID generation', () => {
  it('generates unique user IDs', () => {
    const firstId = generateUserId();
    const secondId = generateUserId();

    assert.notEqual(firstId, secondId);
  });
});