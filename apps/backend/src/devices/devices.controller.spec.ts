import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import request from 'supertest';

import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { DevicesModule } from './devices.module';

describe('Device Registration (integration)', () => {
  let app: INestApplication;

  // Define fictional owner and device credentials.
  const ownerId = '550e8400-e29b-41d4-a716-446655440000';
  const deviceId = '550e8400-e29b-41d4-a716-446655440001';

  const bootstrapToken = Buffer.alloc(32, 1).toString('base64url');
  const deviceToken = Buffer.alloc(32, 3).toString('base64url');

  const bootstrapHash = createHash('sha256').update(bootstrapToken).digest('hex');

  // Mock database operations used during registration.
  const createMany = jest.fn().mockResolvedValue({ count: 1 });

  const create = jest.fn().mockResolvedValue({
    id: deviceId,
    name: 'Test Laptop',
    createdAt: new Date(),
  });

  const findUnique = jest.fn();

  const transactionClient = {
    owner: { createMany },
    device: { create },
  };

  const transaction = jest.fn(async (work: (tx: typeof transactionClient) => Promise<unknown>) =>
    work(transactionClient),
  );

  // Initialize an isolated application with mocked persistence.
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
        $transaction: transaction,
        deviceCredential: { findUnique },
      })
      .compile();

    app = moduleRef.createNestApplication();

    await app.init();
  });

  // Reset mock state before each test.
  beforeEach(() => {
    jest.clearAllMocks();
    findUnique.mockReset();
    findUnique.mockResolvedValue(null);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('should register a device using the bootstrap token', async () => {
    const response = await request(app.getHttpServer())
      .post('/devices/register')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({ name: 'Test Laptop' })
      .expect(201);

    expect(response.body.deviceId).toBe(deviceId);
    expect(response.body.tokenType).toBe('Bearer');
    expect(response.body.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // Verify that the stored credential is hashed.
    const expectedHash = createHash('sha256').update(response.body.accessToken).digest('hex');

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          ownerId,
          name: 'Test Laptop',
          credential: {
            create: {
              tokenHash: expectedHash,
              expiresAt: expect.any(Date),
            },
          },
        },
      }),
    );

    expect(response.body).not.toHaveProperty('tokenHash');
  });

  it('should reject unauthenticated registration', async () => {
    await request(app.getHttpServer())
      .post('/devices/register')
      .send({ name: 'Test Laptop' })
      .expect(401);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('should reject registration using a device token', async () => {
    findUnique.mockResolvedValue({
      expiresAt: new Date(Date.now() + 60_000),
      device: {
        id: deviceId,
        ownerId,
        revokedAt: null,
      },
    });

    await request(app.getHttpServer())
      .post('/devices/register')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ name: 'Test Laptop' })
      .expect(403);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('should reject an empty device name', async () => {
    await request(app.getHttpServer())
      .post('/devices/register')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({ name: '   ' })
      .expect(400);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('should reject an oversized device name', async () => {
    await request(app.getHttpServer())
      .post('/devices/register')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({ name: 'a'.repeat(101) })
      .expect(400);
  });

  it('should reject client-supplied owner identifiers', async () => {
    await request(app.getHttpServer())
      .post('/devices/register')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({
        name: 'Test Laptop',
        ownerId,
      })
      .expect(400);
  });
});
