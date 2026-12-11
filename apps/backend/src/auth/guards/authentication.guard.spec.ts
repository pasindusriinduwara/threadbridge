import { Controller, Get } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import request from 'supertest';

import { PrismaService } from '../../prisma/prisma.service';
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

  // Define fictional owner and bootstrap credentials.
  const ownerId = '550e8400-e29b-41d4-a716-446655440000';

  const validToken = Buffer.alloc(32, 1).toString('base64url');
  const invalidToken = Buffer.alloc(32, 2).toString('base64url');

  const tokenHash = createHash('sha256').update(validToken).digest('hex');

  // Define fictional device credentials.
  const deviceId = '550e8400-e29b-41d4-a716-446655440001';
  const deviceToken = Buffer.alloc(32, 3).toString('base64url');

  // Mock the Prisma credential lookup.
  const findUnique = jest.fn();

  /**
   * Creates a valid fictional device credential.
   */
  function createDeviceCredential() {
    return {
      expiresAt: new Date(Date.now() + 60_000),
      device: {
        id: deviceId,
        ownerId,
        revokedAt: null,
      },
    };
  }

  // Initialize an isolated NestJS testing application.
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
      .overrideProvider(PrismaService)
      .useValue({
        deviceCredential: {
          findUnique,
        },
      })
      .compile();

    app = moduleRef.createNestApplication();

    await app.init();
  });

  // Reset database mock behavior before each test.
  beforeEach(() => {
    findUnique.mockReset();
    findUnique.mockResolvedValue(null);
  });

  // Release application resources after testing.
  afterAll(async () => {
    await app?.close();
  });

  // Bootstrap authentication tests.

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

  // Device authentication tests.

  it('should authenticate a valid device token', async () => {
    findUnique.mockResolvedValue(createDeviceCredential());

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(200)
      .expect({
        principalType: 'device',
        ownerId,
        deviceId,
        permissions: [
          'auth:read-self',
          'project:create',
          'project:read',
          'context:read',
          'context:write',
          'instruction:poll',
          'result:read',
          'result:write',
          'project:update',
          'project:archive',
        ],
      });

    // Verify that the raw token is hashed before database lookup.
    expect(findUnique).toHaveBeenCalledWith({
      where: {
        tokenHash: createHash('sha256').update(deviceToken).digest('hex'),
      },
      include: {
        device: true,
      },
    });
  });

  it('should reject expired device credentials', async () => {
    findUnique.mockResolvedValue({
      ...createDeviceCredential(),
      expiresAt: new Date(Date.now() - 1000),
    });

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(401);
  });

  it('should reject revoked devices', async () => {
    const credential = createDeviceCredential();

    findUnique.mockResolvedValue({
      ...credential,
      device: {
        ...credential.device,
        revokedAt: new Date(),
      },
    });

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(401);
  });

  it('should reject devices belonging to another owner', async () => {
    const credential = createDeviceCredential();

    findUnique.mockResolvedValue({
      ...credential,
      device: {
        ...credential.device,
        ownerId: '550e8400-e29b-41d4-a716-446655440002',
      },
    });

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(401);
  });

  it('should reject requests when database authentication fails', async () => {
    findUnique.mockRejectedValue(new Error('Database unavailable'));

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(503);
  });
});
