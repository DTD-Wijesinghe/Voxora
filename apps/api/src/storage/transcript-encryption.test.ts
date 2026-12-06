import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import {
  encryptTranscript,
  decryptTranscript,
} from './transcript-encryption.js';

describe('Transcript Encryption', () => {
  before(() => {
    process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY =
      randomBytes(32).toString('base64');
  });

  it('should encrypt and decrypt a transcript', () => {
    const original = 'Hello, welcome to Voxora.';

    const encrypted = encryptTranscript(original);
    const decrypted = decryptTranscript(encrypted);

    assert.equal(decrypted, original);
    assert.notEqual(encrypted.ciphertext, original);
  });

  it('should produce different ciphertext for the same transcript', () => {
    const original = 'Voxora transcript test';

    const first = encryptTranscript(original);
    const second = encryptTranscript(original);

    assert.notEqual(first.iv, second.iv);
    assert.notEqual(first.ciphertext, second.ciphertext);
  });

  it('should reject modified encrypted data', () => {
    const encrypted = encryptTranscript('Test transcript');

    const modified = {
      ...encrypted,
      ciphertext: Buffer.from('modified').toString('base64'),
    };

    assert.throws(() => decryptTranscript(modified));
  });

  it('should reject an invalid encryption key', () => {
    const originalKey = process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY;

    process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY = 'invalid-key';

    try {
      assert.throws(
        () => encryptTranscript('Test transcript'),
        /Invalid transcript encryption key/,
      );
    } finally {
      process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY = originalKey;
    }
  });
});