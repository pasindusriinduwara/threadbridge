import { validateEnv } from './env.validation';

describe('Environment Validation', () => {
  // Use fictional credentials instead of real database secrets.
  const validConfig = {
    NODE_ENV: 'development',
    PORT: '3000',
    DATABASE_URL: 'postgresql://test:password@ep-example-pooler.neon.tech/neondb',
    DIRECT_URL: 'postgresql://test:password@ep-example.neon.tech/neondb',
    AUTH_OWNER_ID: '550e8400-e29b-41d4-a716-446655440000',
    AUTH_BOOTSTRAP_TOKEN_HASH: 'a'.repeat(64),
  };

  it('should accept valid configuration', () => {
    const result = validateEnv(validConfig);

    expect(result.NODE_ENV).toBe('development');
    expect(result.PORT).toBe(3000);
  });

  it('should reject an invalid port', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        PORT: '99999',
      }),
    ).toThrow('PORT must be an integer between 1 and 65535');
  });

  it('should reject an unsupported environment', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        NODE_ENV: 'invalid',
      }),
    ).toThrow('NODE_ENV must be development, production or test');
  });

  it('should reject a missing database URL', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        DATABASE_URL: '',
      }),
    ).toThrow('DATABASE_URL is required');
  });

  it('should reject an invalid database protocol', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        DATABASE_URL: 'https://example.com',
      }),
    ).toThrow('DATABASE_URL must use a PostgreSQL protocol');
  });

  it('should reject a pooled migration connection', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        DIRECT_URL: validConfig.DATABASE_URL,
      }),
    ).toThrow('DIRECT_URL must use a direct database connection');
  });

  it('should reject mismatched Neon endpoints', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        DIRECT_URL: 'postgresql://test:password@ep-other.neon.tech/neondb',
      }),
    ).toThrow('DATABASE_URL and DIRECT_URL must target the same Neon endpoint');
  });

  it('should require a direct URL in development', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        DIRECT_URL: undefined,
      }),
    ).toThrow('DIRECT_URL is required');
  });

  it('should allow production runtime without a direct URL', () => {
    const result = validateEnv({
      ...validConfig,
      NODE_ENV: 'production',
      DIRECT_URL: undefined,
    });

    expect(result.DIRECT_URL).toBeUndefined();
  });
  // Reject an invalid owner identifier.
  it('should reject an invalid owner UUID', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        AUTH_OWNER_ID: 'invalid-uuid',
      }),
    ).toThrow('AUTH_OWNER_ID must be a valid UUID v4');
  });

  // Reject an invalid bootstrap credential hash.
  it('should reject an invalid bootstrap token hash', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        AUTH_BOOTSTRAP_TOKEN_HASH: 'invalid-hash',
      }),
    ).toThrow('AUTH_BOOTSTRAP_TOKEN_HASH must be a valid SHA-256 hash');
  });

  // Validate authentication even without a direct database URL.
  it('should validate authentication in production', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        NODE_ENV: 'production',
        DIRECT_URL: undefined,
        AUTH_OWNER_ID: 'invalid-uuid',
      }),
    ).toThrow('AUTH_OWNER_ID must be a valid UUID v4');
  });
});
