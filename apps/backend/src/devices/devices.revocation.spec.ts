import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import request from 'supertest';

import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { DevicesModule } from './devices.module';

describe('Device Revocation (integration)', () => {
  let app: INestApplication;

  // Define fictional owner and device credentials.
  const ownerId = '550e8400-e29b-41d4-a716-446655440000';
  const deviceId = '550e8400-e29b-41d4-a716-446655440001';

  const bootstrapToken = Buffer.alloc(32, 1).toString('base64url');
  const deviceToken = Buffer.alloc(32, 3).toString('base64url');

  const bootstrapHash = createHash('sha256').update(bootstrapToken).digest('hex');

  const revokeUrl = `/devices/${deviceId}/revoke`;

  // Mock database operations.
  const updateMany = jest.fn();
  const findFirst = jest.fn();
  const findUnique = jest.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule, DevicesModule],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          AUTH_OWNER_ID: ownerId,
          AUTH_BOOTSTRAP_TOKEN_HASH: bootstrapHash,
        }),
      )
      .overrideProvider(PrismaService)
      .useValue({
        device: {
          updateMany,
          findFirst,
        },
        deviceCredential: {
          findUnique,
        },
      })
      .compile();

    app = moduleRef.createNestApplication();

    await app.init();
  });

  beforeEach(() => {
    // Reset database behavior before each test.
    jest.resetAllMocks();

    updateMany.mockResolvedValue({ count: 1 });
    findFirst.mockResolvedValue(null);
    findUnique.mockResolvedValue(null);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('should allow the owner to revoke a device', async () => {
    await request(app.getHttpServer())
      .patch(revokeUrl)
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .expect(204);

    // Verify ownership and active-device constraints.
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: deviceId,
        ownerId,
        revokedAt: null,
      },
      data: {
        revokedAt: expect.any(Date),
      },
    });

    expect(findFirst).not.toHaveBeenCalled();
  });

  it('should allow repeated revocation requests', async () => {
    // Simulate an already revoked device.
    updateMany.mockResolvedValue({ count: 0 });
    findFirst.mockResolvedValue({ id: deviceId });

    await request(app.getHttpServer())
      .patch(revokeUrl)
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .expect(204);

    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: deviceId,
        ownerId,
      },
      select: {
        id: true,
      },
    });
  });

  it('should reject an invalid device UUID', async () => {
    await request(app.getHttpServer())
      .patch('/devices/invalid-id/revoke')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .expect(400);

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('should reject unauthenticated revocation requests', async () => {
    await request(app.getHttpServer()).patch(revokeUrl).expect(401);

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('should prevent devices from revoking other devices', async () => {
    findUnique.mockResolvedValue({
      expiresAt: new Date(Date.now() + 60_000),
      device: {
        id: deviceId,
        ownerId,
        revokedAt: null,
      },
    });

    await request(app.getHttpServer())
      .patch(revokeUrl)
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(403);

    expect(updateMany).not.toHaveBeenCalled();
  });

  it('should return 404 for an unknown device', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    findFirst.mockResolvedValue(null);

    await request(app.getHttpServer())
      .patch(revokeUrl)
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .expect(404);
  });

  it('should restrict revocation to devices owned by the owner', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    findFirst.mockResolvedValue(null);

    await request(app.getHttpServer())
      .patch(revokeUrl)
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .expect(404);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: deviceId,
        ownerId,
        revokedAt: null,
      },
      data: {
        revokedAt: expect.any(Date),
      },
    });

    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: deviceId,
        ownerId,
      },
      select: {
        id: true,
      },
    });
  });
});
