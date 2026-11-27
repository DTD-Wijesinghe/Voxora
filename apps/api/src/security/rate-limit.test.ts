import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';

describe('Rate limiting', () => {
  it('allows requests within the rate limit', async () => {
    const app = Fastify();

    await app.register(rateLimit, {
      max: 2,
      timeWindow: '1 minute',
    });

    app.get('/test', async () => ({
      message: 'Request successful',
    }));

    await app.ready();

    const firstResponse = await app.inject({
      method: 'GET',
      url: '/test',
    });

    const secondResponse = await app.inject({
      method: 'GET',
      url: '/test',
    });

    assert.equal(firstResponse.statusCode, 200);
    assert.equal(secondResponse.statusCode, 200);

    await app.close();
  });

  it('blocks requests exceeding the rate limit', async () => {
    const app = Fastify();

    await app.register(rateLimit, {
      max: 2,
      timeWindow: '1 minute',
    });

    app.get('/test', async () => ({
      message: 'Request successful',
    }));

    await app.ready();

    await app.inject({ method: 'GET', url: '/test' });
    await app.inject({ method: 'GET', url: '/test' });

    const thirdResponse = await app.inject({
      method: 'GET',
      url: '/test',
    });

    assert.equal(thirdResponse.statusCode, 429);

    await app.close();
  });
});