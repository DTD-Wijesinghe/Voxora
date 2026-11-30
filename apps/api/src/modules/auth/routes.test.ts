
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';

import { registerAuthRoutes } from './routes.js';

describe('Authentication API', () => {
  const app = Fastify();

  before(async () => {
    await registerAuthRoutes(app);
  });

  after(async () => {
    await app.close();
  });

  const testEmail = `test-${Date.now()}@example.com`;
  const testPassword = 'TestPassword123';
  const testDisplayName = 'Test User';

  let authToken = '';

  it('registers a new user successfully', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: testEmail,
        password: testPassword,
        displayName: testDisplayName,
      },
    });

    assert.equal(response.statusCode, 201);

    const result = response.json();

    assert.ok(result.token);
    assert.equal(result.user.email, testEmail);
    assert.equal(result.user.displayName, testDisplayName);
    assert.equal(result.user.role, 'attendee');

    authToken = result.token;
  });

  it('rejects duplicate email registration', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: testEmail,
        password: testPassword,
        displayName: testDisplayName,
      },
    });

    assert.equal(response.statusCode, 409);
  });

  it('rejects invalid email registration', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'invalid-email',
        password: testPassword,
        displayName: testDisplayName,
      },
    });

    assert.equal(response.statusCode, 400);
  });

  it('rejects weak passwords', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: `weak-${Date.now()}@example.com`,
        password: '123',
        displayName: testDisplayName,
      },
    });

    assert.equal(response.statusCode, 400);
  });

  it('logs in with correct credentials', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: testEmail,
        password: testPassword,
      },
    });

    assert.equal(response.statusCode, 200);

    const result = response.json();

    assert.ok(result.token);
    assert.equal(result.user.email, testEmail);
    assert.equal(result.user.role, 'attendee');

    authToken = result.token;
  });

  it('rejects incorrect passwords', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: {
        email: testEmail,
        password: 'WrongPassword123',
      },
    });

    assert.equal(response.statusCode, 401);
  });

  it('returns the authenticated user profile', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {
        authorization: `Bearer ${authToken}`,
      },
    });

    assert.equal(response.statusCode, 200);

    const result = response.json();

    assert.equal(result.email, testEmail);
    assert.equal(result.displayName, testDisplayName);
    assert.equal(result.role, 'attendee');
  });

  it('rejects profile requests without authentication', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
    });

    assert.equal(response.statusCode, 401);
  });

  it('logs out successfully', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: {
        authorization: `Bearer ${authToken}`,
      },
      payload: {},
    });

    assert.equal(response.statusCode, 204);
  });

  it('rejects a revoked token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {
        authorization: `Bearer ${authToken}`,
      },
    });

    assert.equal(response.statusCode, 401);
  });
});
