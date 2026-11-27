import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  isValidEmail,
  isValidPassword,
  isValidDisplayName,
  isValidSessionId,
  isValidFile,
  MAX_FILE_SIZE,
} from './validation.js';

describe('Email validation', () => {
  it('accepts a valid email', () => {
    assert.equal(isValidEmail('user@example.com'), true);
  });

  it('rejects an invalid email', () => {
    assert.equal(isValidEmail('invalid-email'), false);
  });
});

describe('Password validation', () => {
  it('accepts a password with 8 characters', () => {
    assert.equal(isValidPassword('password'), true);
  });

  it('rejects a password shorter than 8 characters', () => {
    assert.equal(isValidPassword('pass'), false);
  });

  it('rejects a password longer than 128 characters', () => {
    assert.equal(isValidPassword('a'.repeat(129)), false);
  });
});

describe('Display name validation', () => {
  it('accepts a valid display name', () => {
    assert.equal(isValidDisplayName('Anushanth'), true);
  });

  it('rejects an empty display name', () => {
    assert.equal(isValidDisplayName(''), false);
  });

  it('rejects a display name containing invalid characters', () => {
    assert.equal(isValidDisplayName('<script>'), false);
  });
});

describe('Session ID validation', () => {
  it('accepts a valid UUID version 4', () => {
    assert.equal(
      isValidSessionId('550e8400-e29b-41d4-a716-446655440000'),
      true,
    );
  });

  it('rejects an invalid session ID', () => {
    assert.equal(isValidSessionId('invalid-session-id'), false);
  });
});

describe('File validation', () => {
  it('accepts a valid PDF file', () => {
    assert.equal(
      isValidFile('document.pdf', 'application/pdf', 1024),
      true,
    );
  });

  it('accepts a valid DOCX file', () => {
    assert.equal(
      isValidFile(
        'document.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        1024,
      ),
      true,
    );
  });

  it('rejects an unsupported file type', () => {
    assert.equal(
      isValidFile('document.exe', 'application/octet-stream', 1024),
      false,
    );
  });

  it('rejects a file exceeding the maximum size', () => {
    assert.equal(
      isValidFile('large.pdf', 'application/pdf', MAX_FILE_SIZE + 1),
      false,
    );
  });

  it('rejects a filename containing path traversal', () => {
    assert.equal(
      isValidFile('../document.pdf', 'application/pdf', 1024),
      false,
    );
  });

  it('rejects an empty file', () => {
    assert.equal(
      isValidFile('document.pdf', 'application/pdf', 0),
      false,
    );
  });
});