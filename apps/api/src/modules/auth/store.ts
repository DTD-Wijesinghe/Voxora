import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import {
  readPersistent,
  writePersistent,
} from '../../storage/persistent-store.js';

export type AuthRole = 'admin' | 'organizer' | 'attendee';

export interface AuthUser {
  role: AuthRole;
  email: string;
  displayName: string;
  expiresAt: number;
}

interface StoredUser {
  email: string;
  displayName: string;
  passwordHash: string;
  role: AuthRole;
  createdAt: string;
}

const scrypt = promisify(scryptCallback);
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000;

const registeredUsers = new Map<string, StoredUser>();
const tokens = new Map<string, AuthUser>();

// Load previously registered users when the API starts.
const storedUsers = readPersistent<StoredUser[]>('users.json', []);

for (const user of storedUsers) {
  registeredUsers.set(user.email, user);
}

function persistUsers(): void {
  writePersistent(
    'users.json',
    Array.from(registeredUsers.values()),
  );
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');

  const derivedKey = (await scrypt(
    password,
    salt,
    64,
  )) as Buffer;

  return `${salt}:${derivedKey.toString('hex')}`;
}

async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const [salt, hash] = storedHash.split(':');

  if (!salt || !hash || !/^[a-f0-9]{128}$/i.test(hash)) {
    return false;
  }

  const derivedKey = (await scrypt(
    password,
    salt,
    64,
  )) as Buffer;

  const storedKey = Buffer.from(hash, 'hex');

  return timingSafeEqual(derivedKey, storedKey);
}

export function issueToken(
  user: Omit<AuthUser, 'expiresAt'>,
): { token: string; user: AuthUser } {
  const token = randomBytes(32).toString('hex');

  const authenticatedUser: AuthUser = {
    ...user,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  };

  tokens.set(token, authenticatedUser);

  return {
    token,
    user: authenticatedUser,
  };
}

export function getUserFromToken(
  token: string | undefined,
): AuthUser | null {
  if (!token) return null;

  const user = tokens.get(token);

  if (!user) return null;

  if (Date.now() >= user.expiresAt) {
    tokens.delete(token);
    return null;
  }

  return user;
}

export function revokeToken(token: string | undefined): void {
  if (token) {
    tokens.delete(token);
  }
}

export async function registerUser(
  email: string,
  password: string,
  displayName: string,
  role: AuthRole = 'attendee',
): Promise<{ token: string; user: AuthUser }> {
  const normalizedEmail = email.trim().toLowerCase();

  if (registeredUsers.has(normalizedEmail)) {
    throw new Error('USER_ALREADY_EXISTS');
  }

  const passwordHash = await hashPassword(password);

  const newUser: StoredUser = {
    email: normalizedEmail,
    displayName,
    passwordHash,
    role,
    createdAt: new Date().toISOString(),
  };

  registeredUsers.set(normalizedEmail, newUser);
  persistUsers();

  return issueToken({
    email: normalizedEmail,
    displayName,
    role,
  });
}

export async function isRegisteredUser(
  email: string,
  password: string,
): Promise<{ displayName: string; role: AuthRole } | null> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = registeredUsers.get(normalizedEmail);

  if (!user) return null;

  const passwordIsValid = await verifyPassword(
    password,
    user.passwordHash,
  );

  if (!passwordIsValid) return null;

  return {
    displayName: user.displayName,
    role: user.role,
  };
}

export function hasRegisteredUser(email: string): boolean {
  return registeredUsers.has(email.trim().toLowerCase());
}

export function deleteRegisteredUser(email: string): void {
  registeredUsers.delete(email.trim().toLowerCase());
  persistUsers();
}

export function cleanExpiredTokens(): void {
  const now = Date.now();

  for (const [token, user] of tokens.entries()) {
    if (now >= user.expiresAt) {
      tokens.delete(token);
    }
  }
}