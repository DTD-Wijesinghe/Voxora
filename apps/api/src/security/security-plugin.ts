import type { FastifyReply, FastifyRequest } from 'fastify';

import { verifyToken } from './authentication.js';
import { hasPermission, hasRole, type Permission, type UserRole } from './authorization.js';

declare module 'fastify' {
  interface FastifyRequest {
    authenticatedUser: {
      userId: string;
      role: UserRole;
    } | null;
  }
}

// Extract and verify the authentication token
export async function requireAuthentication(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const authorization = request.headers.authorization;

  if (!authorization?.startsWith('Bearer ')) {
    reply.code(401).send({
      code: 'UNAUTHORIZED',
      message: 'Authentication is required',
    });
    return;
  }

  const token = authorization.slice(7).trim();

  if (!token || token.includes(' ')) {
    reply.code(401).send({
      code: 'INVALID_TOKEN',
      message: 'Invalid authentication token',
    });
    return;
  }

  const user = verifyToken(token);

  if (!user) {
    reply.code(401).send({
      code: 'INVALID_TOKEN',
      message: 'Authentication token is invalid or expired',
    });
    return;
  }

  request.authenticatedUser = {
    userId: user.userId,
    role: user.role,
  };
}

// Check whether the authenticated user has a required role
export function requireRoles(...roles: UserRole[]) {
  return async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    if (!request.authenticatedUser) {
      reply.code(401).send({
        code: 'UNAUTHORIZED',
        message: 'Authentication is required',
      });
      return;
    }

    if (!hasRole(request.authenticatedUser, roles)) {
      reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action',
      });
    }
  };
}

// Check whether the authenticated user has a required permission
export function requirePermission(permission: Permission) {
  return async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> => {
    if (!request.authenticatedUser) {
      reply.code(401).send({
        code: 'UNAUTHORIZED',
        message: 'Authentication is required',
      });
      return;
    }

    if (!hasPermission(request.authenticatedUser.role, permission)) {
      reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action',
      });
    }
  };
}