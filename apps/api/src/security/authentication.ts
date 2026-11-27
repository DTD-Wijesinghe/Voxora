import {
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';

import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

const TOKEN_EXPIRY_MS = 8 * 60 * 60 * 1000;
const PASSWORD_KEY_LENGTH = 64;

export interface AuthToken {
  userId: string;
  role: 'admin' | 'organizer' | 'attendee';
  expiresAt: number;
}

const activeTokens = new Map<string, AuthToken>();

// Hash passwords securely
export async function hashPassword(password: string): Promise<string> {
  if (password.length < 8 || password.length > 128) {
    throw new Error('Password must contain 8–128 characters');
  }

  const salt = randomBytes(16).toString('hex');

  const derivedKey = (await scrypt(
    password,
    salt,
    PASSWORD_KEY_LENGTH,
  )) as Buffer;

  return `${salt}:${derivedKey.toString('hex')}`;
}

// Verify passwords
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  try {
    const [salt, storedKey] = storedHash.split(':');

    if (!salt || !storedKey || !/^[a-f0-9]{32}$/i.test(salt)) {
      return false;
    }

    if (!/^[a-f0-9]{128}$/i.test(storedKey)) {
      return false;
    }

    const expectedKey = Buffer.from(storedKey, 'hex');

    const actualKey = (await scrypt(
      password,
      salt,
      PASSWORD_KEY_LENGTH,
    )) as Buffer;

    return timingSafeEqual(expectedKey, actualKey);
  } catch {
    return false;
  }
}

// Generate an authentication token
export function generateToken(
  userId: string,
  role: AuthToken['role'],
): string {
  const token = randomBytes(32).toString('hex');

  activeTokens.set(token, {
    userId,
    role,
    expiresAt: Date.now() + TOKEN_EXPIRY_MS,
  });

  return token;
}

// Verify authentication token
export function verifyToken(token: string): AuthToken | null {
  const user = activeTokens.get(token);

  if (!user || user.expiresAt <= Date.now()) {
    activeTokens.delete(token);
    return null;
  }

  return user;
}

// Revoke authentication token
export function revokeToken(token: string): void {
  activeTokens.delete(token);
}

// Remove expired tokens
export function cleanExpiredTokens(): void {
  const now = Date.now();

  for (const [token, user] of activeTokens.entries()) {
    if (user.expiresAt <= now) {
      activeTokens.delete(token);
    }
  }
}

// Generate a unique user ID
export function generateUserId(): string {
  return randomUUID();
}