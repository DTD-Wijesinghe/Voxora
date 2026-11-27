import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';

import {
  generateToken,
  revokeToken,
} from './authentication.js';

import {
  requireAuthentication,
  requireRoles,
  requirePermission,
} from './security-plugin.js';

describe('Fastify security middleware', () => {
  const app = Fastify();

  const attendeeToken = generateToken('attendee-1', 'attendee');
  const organizerToken = generateToken('organizer-1', 'organizer');

  app.get(
    '/protected',
    { preHandler: [requireAuthentication] },
    async (request) => ({
      message: 'Authenticated successfully',
      user: request.authenticatedUser,
    }),
  );

  app.get(
    '/admin',
    {
      preHandler: [
        requireAuthentication,
        requireRoles('admin'),
      ],
    },
    async () => ({ message: 'Admin access granted' }),
  );

  app.get(
    '/organizer',
    {
      preHandler: [
        requireAuthentication,
        requireRoles('organizer'),
      ],
    },
    async () => ({ message: 'Organizer access granted' }),
  );

  app.get(
    '/manage-sessions',
    {
      preHandler: [
        requireAuthentication,
        requirePermission('manage_sessions'),
      ],
    },
    async () => ({ message: 'Session management access granted' }),
  );

  after(async () => {
    revokeToken(attendeeToken);
    revokeToken(organizerToken);
    await app.close();
  });

  it('rejects requests without authentication', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
    });

    assert.equal(response.statusCode, 401);
  });

  it('rejects invalid authentication tokens', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        authorization: 'Bearer invalid-token',
      },
    });

    assert.equal(response.statusCode, 401);
  });

  it('accepts a valid authentication token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: {
        authorization: `Bearer ${attendeeToken}`,
      },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(
      response.json().user.userId,
      'attendee-1',
    );
  });

  it('prevents attendees from accessing admin routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/admin',
      headers: {
        authorization: `Bearer ${attendeeToken}`,
      },
    });

    assert.equal(response.statusCode, 403);
  });

  it('allows organizers to access organizer routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/organizer',
      headers: {
        authorization: `Bearer ${organizerToken}`,
      },
    });

    assert.equal(response.statusCode, 200);
  });

  it('allows organizers to manage sessions', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/manage-sessions',
      headers: {
        authorization: `Bearer ${organizerToken}`,
      },
    });

    assert.equal(response.statusCode, 200);
  });

  it('prevents attendees from managing sessions', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/manage-sessions',
      headers: {
        authorization: `Bearer ${attendeeToken}`,
      },
    });

    assert.equal(response.statusCode, 403);
  });
});