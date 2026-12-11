import { Controller, Get } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import request from 'supertest';

import { AuthModule } from '../auth.module';
import { Public } from '../decorators/public.decorator';
import { RequirePermissions } from '../decorators/permissions.decorator';

/**
 * Provides isolated endpoints for testing access control policies.
 */
@Controller('auth-test')
class AuthTestController {
  @Public()
  @Get('public')
  publicRoute() {
    return { status: 'ok' };
  }

  @Get('unconfigured')
  unconfiguredRoute() {
    return { status: 'ok' };
  }

  @Get('project')
  @RequirePermissions('project:read')
  protectedRoute() {
    return { status: 'ok' };
  }

  @Public()
  @RequirePermissions('project:read')
  @Get('conflicting')
  conflictingRoute() {
    return { status: 'ok' };
  }
}

describe('AuthenticationGuard (integration)', () => {
  let app: INestApplication;

  // Define fictional credentials for isolated authentication tests.
  const ownerId = '550e8400-e29b-41d4-a716-446655440000';

  const validToken = Buffer.alloc(32, 1).toString('base64url');
  const invalidToken = Buffer.alloc(32, 2).toString('base64url');

  const tokenHash = createHash('sha256').update(validToken).digest('hex');

  // Initialize an isolated NestJS application.
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [AuthTestController],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          AUTH_OWNER_ID: ownerId,
          AUTH_BOOTSTRAP_TOKEN_HASH: tokenHash,
        }),
      )
      .compile();

    app = moduleRef.createNestApplication();

    await app.init();
  });

  // Release application resources after testing.
  afterAll(async () => {
    await app?.close();
  });

  it('should allow public routes without authentication', async () => {
    await request(app.getHttpServer()).get('/auth-test/public').expect(200);
  });

  it('should reject requests without a token', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .expect(401)
      .expect('WWW-Authenticate', 'Bearer realm="ThreadBridge"');
  });

  it('should reject an invalid bootstrap token', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${invalidToken}`)
      .expect(401);
  });

  it('should reject an unsupported authorization scheme', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Basic ${validToken}`)
      .expect(401);
  });

  it('should return the verified owner identity', async () => {
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${validToken}`)
      .expect(200)
      .expect({
        principalType: 'owner-admin',
        ownerId,
        permissions: ['auth:read-self', 'device:register', 'device:revoke'],
      });
  });

  it('should reject routes without a permission policy', async () => {
    await request(app.getHttpServer())
      .get('/auth-test/unconfigured')
      .set('Authorization', `Bearer ${validToken}`)
      .expect(403);
  });

  it('should reject principals with insufficient permissions', async () => {
    await request(app.getHttpServer())
      .get('/auth-test/project')
      .set('Authorization', `Bearer ${validToken}`)
      .expect(403);
  });

  it('should reject conflicting route security policies', async () => {
    await request(app.getHttpServer()).get('/auth-test/conflicting').expect(403);
  });
});
