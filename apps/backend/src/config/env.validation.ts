/**
 * Supported application environments.
 */
export type NodeEnvironment = 'development' | 'production' | 'test';

/**
 * Defines the validated backend configuration.
 */
export interface EnvironmentVariables {
  NODE_ENV: NodeEnvironment;
  PORT: number;
  DATABASE_URL: string;
  DIRECT_URL?: string;
  AUTH_OWNER_ID: string;
  AUTH_BOOTSTRAP_TOKEN_HASH: string;
}

/**
 * Parses and validates a PostgreSQL connection URL
 * without exposing sensitive credentials.
 */
function parseDatabaseUrl(value: unknown, variableName: string): URL {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${variableName} is required`);
  }

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a valid URL`);
  }

  // Restrict connections to supported PostgreSQL protocols.
  if (!['postgresql:', 'postgres:'].includes(url.protocol)) {
    throw new Error(`${variableName} must use a PostgreSQL protocol`);
  }

  // Ensure essential connection information is present.
  if (!url.hostname || !url.username || !url.password || url.pathname.length <= 1) {
    throw new Error(`${variableName} has incomplete connection details`);
  }

  return url;
}

/**
 * Validates environment variables before the
 * NestJS application starts.
 */
export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const nodeEnv = config.NODE_ENV ?? 'development';

  // Validate the application environment.
  if (nodeEnv !== 'development' && nodeEnv !== 'production' && nodeEnv !== 'test') {
    throw new Error('NODE_ENV must be development, production or test');
  }

  // Convert the environment port into a number.
  const rawPort = config.PORT ?? '3000';

  if (typeof rawPort !== 'string' && typeof rawPort !== 'number') {
    throw new Error('PORT must be a valid number');
  }

  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  // Validate the runtime database connection.
  const databaseUrl = parseDatabaseUrl(config.DATABASE_URL, 'DATABASE_URL');

  const isNeon = databaseUrl.hostname.endsWith('.neon.tech');

  // Neon runtime connections must use the connection pooler.
  if (isNeon && !databaseUrl.hostname.includes('-pooler.')) {
    throw new Error('DATABASE_URL must use the Neon pooled connection');
  }

  let directUrl: URL | undefined;

  // Require migration credentials during local development.
  if (nodeEnv === 'development' || config.DIRECT_URL !== undefined) {
    directUrl = parseDatabaseUrl(config.DIRECT_URL, 'DIRECT_URL');

    if (directUrl.hostname.includes('-pooler.')) {
      throw new Error('DIRECT_URL must use a direct database connection');
    }

    // Prevent runtime queries and migrations from
    // accidentally targeting different Neon endpoints.
    if (isNeon && databaseUrl.hostname.replace('-pooler.', '.') !== directUrl.hostname) {
      throw new Error('DATABASE_URL and DIRECT_URL must target the same Neon endpoint');
    }

    // Ensure both connections target the same database.
    if (databaseUrl.pathname !== directUrl.pathname) {
      throw new Error('Database URLs must target the same database name');
    }
  }

  // Validate the single-user owner identifier.
  const ownerId = config.AUTH_OWNER_ID;

  const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (typeof ownerId !== 'string' || !uuidV4Pattern.test(ownerId)) {
    throw new Error('AUTH_OWNER_ID must be a valid UUID v4');
  }

  // Validate the stored SHA-256 bootstrap credential hash.
  const bootstrapTokenHash = config.AUTH_BOOTSTRAP_TOKEN_HASH;

  if (typeof bootstrapTokenHash !== 'string' || !/^[0-9a-f]{64}$/i.test(bootstrapTokenHash)) {
    throw new Error('AUTH_BOOTSTRAP_TOKEN_HASH must be a valid SHA-256 hash');
  }

  // Return normalized and type-safe configuration.
  return {
    NODE_ENV: nodeEnv,
    PORT: port,
    DATABASE_URL: databaseUrl.toString(),
    DIRECT_URL: directUrl?.toString(),
    AUTH_OWNER_ID: ownerId.toLowerCase(),
    AUTH_BOOTSTRAP_TOKEN_HASH: bootstrapTokenHash.toLowerCase(),
  };
}
