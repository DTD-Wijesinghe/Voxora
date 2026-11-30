
import type {
  FastifyInstance,
  FastifyRequest,
} from 'fastify';

import {
  getUserFromToken,
  hasRegisteredUser,
  isRegisteredUser,
  issueToken,
  registerUser,
  revokeToken,
} from './store.js';

import {
  isValidEmail,
  isValidPassword,
  isValidDisplayName,
} from '../../security/validation.js';

import { appendAudit } from '../../storage/persistent-store.js';

interface AuthBody {
  email: string;
  password: string;
  displayName?: string;
}

function getBearerToken(
  request: FastifyRequest,
): string | undefined {
  const authorization = request.headers.authorization;

  if (!authorization?.startsWith('Bearer ')) {
    return undefined;
  }

  return authorization.slice(7).trim();
}

export async function registerAuthRoutes(
  app: FastifyInstance,
): Promise<void> {

  // =====================================
  // REGISTER
  // =====================================

  app.post<{ Body: AuthBody }>(
    '/api/auth/register',
    async (request, reply) => {
      const { email, password, displayName } =
        request.body ?? {};

      if (
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        typeof displayName !== 'string'
      ) {
        return reply.code(400).send({
          message:
            'Email, password and display name are required.',
        });
      }

      const normalizedEmail = email.trim().toLowerCase();

      if (!isValidEmail(normalizedEmail)) {
        return reply.code(400).send({
          message: 'Invalid email address.',
        });
      }

      if (!isValidPassword(password)) {
        return reply.code(400).send({
          message:
            'Password must be between 8 and 128 characters.',
        });
      }

      if (!isValidDisplayName(displayName)) {
        return reply.code(400).send({
          message: 'Invalid display name.',
        });
      }

      if (hasRegisteredUser(normalizedEmail)) {
        return reply.code(409).send({
          message:
            'An account with this email already exists.',
        });
      }

      try {
        const auth = await registerUser(
          normalizedEmail,
          password,
          displayName.trim(),
          'attendee',
        );

        appendAudit({
          action: 'auth.register',
          email: normalizedEmail,
        });

        return reply.code(201).send(auth);
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === 'USER_ALREADY_EXISTS'
        ) {
          return reply.code(409).send({
            message:
              'An account with this email already exists.',
          });
        }

        request.log.error(
          { err: error },
          'User registration failed',
        );

        return reply.code(500).send({
          message: 'Registration failed.',
        });
      }
    },
  );

  // =====================================
  // LOGIN
  // =====================================

  app.post<{ Body: AuthBody }>(
    '/api/auth/login',
    async (request, reply) => {
      const { email, password } = request.body ?? {};

      if (
        typeof email !== 'string' ||
        typeof password !== 'string'
      ) {
        return reply.code(400).send({
          message: 'Email and password are required.',
        });
      }

      const normalizedEmail = email.trim().toLowerCase();

      if (!isValidEmail(normalizedEmail)) {
        return reply.code(401).send({
          message: 'Invalid email or password.',
        });
      }

      try {
        const registeredUser = await isRegisteredUser(
          normalizedEmail,
          password,
        );

        if (!registeredUser) {
          return reply.code(401).send({
            message: 'Invalid email or password.',
          });
        }

        const auth = issueToken({
          email: normalizedEmail,
          displayName: registeredUser.displayName,
          role: registeredUser.role,
        });

        appendAudit({
          action: 'auth.login',
          email: normalizedEmail,
        });

        return reply.send(auth);
      } catch (error) {
        request.log.error(
          { err: error },
          'User login failed',
        );

        return reply.code(500).send({
          message: 'Login failed.',
        });
      }
    },
  );

  // =====================================
  // LOGOUT
  // =====================================

  app.post(
    '/api/auth/logout',
    async (request, reply) => {
      const token = getBearerToken(request);

      const user = getUserFromToken(token);

      if (!user) {
        return reply.code(401).send({
          message: 'Authentication required.',
        });
      }

      revokeToken(token);

      appendAudit({
        action: 'auth.logout',
        email: user.email,
      });

      return reply.code(204).send();
    },
  );

  // =====================================
  // CURRENT USER PROFILE
  // =====================================

  app.get(
    '/api/auth/me',
    async (request, reply) => {
      const token = getBearerToken(request);
      const user = getUserFromToken(token);

      if (!user) {
        return reply.code(401).send({
          message: 'Authentication required.',
        });
      }

      return reply.send({
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      });
    },
  );
}
