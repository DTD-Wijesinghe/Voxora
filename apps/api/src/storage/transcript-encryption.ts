import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export interface EncryptedTranscript {
  algorithm: 'aes-256-gcm';
  version: 1;
  iv: string;
  authTag: string;
  ciphertext: string;
}

function getEncryptionKey(): Buffer {
  const encodedKey = process.env.VOXORA_TRANSCRIPT_ENCRYPTION_KEY;

  if (!encodedKey) {
    throw new Error('Transcript encryption key is not configured');
  }

  const key = Buffer.from(encodedKey, 'base64');

  if (
    key.length !== 32 ||
    key.toString('base64') !== encodedKey
  ) {
    throw new Error('Invalid transcript encryption key');
  }

  return key;
}

export function encryptTranscript(
  transcript: string,
): EncryptedTranscript {
  if (typeof transcript !== 'string') {
    throw new Error('Transcript must be a string');
  }

  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);

  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(transcript, 'utf8'),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  return {
    algorithm: ALGORITHM,
    version: 1,
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptTranscript(
  encrypted: EncryptedTranscript,
): string {
  if (
    encrypted.algorithm !== ALGORITHM ||
    encrypted.version !== 1
  ) {
    throw new Error('Unsupported transcript encryption format');
  }

  const iv = Buffer.from(encrypted.iv, 'base64');
  const authTag = Buffer.from(encrypted.authTag, 'base64');
  const ciphertext = Buffer.from(encrypted.ciphertext, 'base64');

  if (
    iv.length !== IV_LENGTH ||
    authTag.length !== AUTH_TAG_LENGTH ||
    iv.toString('base64') !== encrypted.iv ||
    authTag.toString('base64') !== encrypted.authTag ||
    ciphertext.toString('base64') !== encrypted.ciphertext
  ) {
    throw new Error('Invalid encrypted transcript data');
  }

  const key = getEncryptionKey();

  const decipher = createDecipheriv(ALGORITHM, key, iv);

  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}