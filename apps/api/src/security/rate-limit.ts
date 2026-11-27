import type { FastifyReply, FastifyRequest } from 'fastify';

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
}

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

const requestCounts = new Map<string, RateLimitRecord>();

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, maxRequests, keyPrefix = 'api' } = options;

  if (
    !Number.isSafeInteger(windowMs) ||
    windowMs <= 0 ||
    !Number.isSafeInteger(maxRequests) ||
    maxRequests <= 0
  ) {
    throw new Error('Invalid rate limit configuration');
  }

  return async (request: FastifyRequest, reply: FastifyReply) => {
    const now = Date.now();
    const key = `${keyPrefix}:${request.ip}`;

    // Remove expired records
    for (const [storedKey, record] of requestCounts) {
      if (record.resetAt <= now) {
        requestCounts.delete(storedKey);
      }
    }

    let record = requestCounts.get(key);

    if (!record || record.resetAt <= now) {
      record = {
        count: 0,
        resetAt: now + windowMs,
      };

      requestCounts.set(key, record);
    }

    record.count++;

    if (record.count > maxRequests) {
      const retryAfter = Math.ceil((record.resetAt - now) / 1000);

      reply.header('Retry-After', String(retryAfter));

      return reply.code(429).send({
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
      });
    }
  };
}