import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { registerSessionRoutes } from './modules/sessions/routes.js';
import { securityConfig } from './security/config.js';
import rateLimit from '@fastify/rate-limit';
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

await app.register(cors, {
  origin: securityConfig.allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  credentials: true,
});
await app.register(websocket);
await app.register(rateLimit, {
  max: 100,
  timeWindow: '1 minute',
  errorResponseBuilder: () => ({
    statusCode: 429,
    error: 'Too Many Requests',
    message: 'Too many requests. Please try again later.',
  }),
});
await registerSessionRoutes(app);

app.get('/health', async () => ({ status: 'ok', service: 'voxora-api' }));

const port = securityConfig.port;
await app.listen({ port, host: '0.0.0.0' });

