
import 'dotenv/config';

import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';

import { registerUploadRoutes } from './modules/uploads/routes.js';

import { MAX_FILE_SIZE } from './security/validation.js';

import { registerSessionRoutes } from './modules/sessions/routes.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { securityConfig } from './security/config.js';

const app = Fastify({
  logger: {
    level: 'info',
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.body.password',
        'req.body.token',
        'req.body.accessToken',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
  },
});

// CORS configuration
await app.register(cors, {
  origin: securityConfig.allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  credentials: true,
});

// WebSocket support
await app.register(websocket);
// File upload support
await app.register(multipart, {
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
    fields: 0,
    parts: 1,
  },
});

// Global rate limiting
await app.register(rateLimit, {
  max: 100,
  timeWindow: '1 minute',
  errorResponseBuilder: () => ({
    statusCode: 429,
    error: 'Too Many Requests',
    message: 'Too many requests. Please try again later.',
  }),
});

// Authentication routes
await registerAuthRoutes(app);
// File upload routes
await registerUploadRoutes(app);

// Existing session routes
await registerSessionRoutes(app);

// Health check
app.get('/health', async () => ({
  status: 'ok',
  service: 'voxora-api',
}));

// Start server
const port = securityConfig.port;

await app.listen({
  port,
  host: '0.0.0.0',
});
