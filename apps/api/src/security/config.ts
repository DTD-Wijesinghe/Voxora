const allowedEnvironments = ['development', 'production', 'test'] as const;

type NodeEnvironment = (typeof allowedEnvironments)[number];

function getEnvironment(): NodeEnvironment {
  const environment = process.env.NODE_ENV ?? 'development';

  if (!allowedEnvironments.includes(environment as NodeEnvironment)) {
    throw new Error('Invalid NODE_ENV configuration');
  }

  return environment as NodeEnvironment;
}

function getPort(): number {
  const port = Number(process.env.PORT ?? 3000);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid port number');
  }

  return port;
}

function getAllowedOrigins(environment: NodeEnvironment): string[] {
  const configuredOrigins = process.env.WEB_ORIGIN;

  if (!configuredOrigins) {
    if (environment === 'production') {
      throw new Error('WEB_ORIGIN must be configured in production');
    }

    return ['http://localhost:5173'];
  }

  const origins = configuredOrigins.split(',').map((value) => {
    const origin = value.trim();

    if (!origin) {
      throw new Error('WEB_ORIGIN contains an empty origin');
    }

    let parsed: URL;

    try {
      parsed = new URL(origin);
    } catch {
      throw new Error('WEB_ORIGIN contains an invalid URL');
    }

    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.origin !== origin
    ) {
      throw new Error('WEB_ORIGIN must contain valid origins only');
    }

    if (
      environment === 'production' &&
      parsed.protocol !== 'https:'
    ) {
      throw new Error('Production WEB_ORIGIN must use HTTPS');
    }

    return parsed.origin;
  });

  return [...new Set(origins)];
}

const environment = getEnvironment();

export const securityConfig = {
  environment,
  port: getPort(),
  allowedOrigins: getAllowedOrigins(environment),
};