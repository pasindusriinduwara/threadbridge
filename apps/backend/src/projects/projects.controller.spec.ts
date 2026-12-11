import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import request from 'supertest';

import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsModule } from './projects.module';

describe('Project Management (integration)', () => {
  let app: INestApplication;

  // Define fictional owner, device and project identities.
  const ownerId = '550e8400-e29b-41d4-a716-446655440000';
  const deviceId = '550e8400-e29b-41d4-a716-446655440001';
  const projectId = '550e8400-e29b-41d4-a716-446655440002';

  const bootstrapToken = Buffer.alloc(32, 1).toString('base64url');
  const deviceToken = Buffer.alloc(32, 3).toString('base64url');

  const bootstrapHash = createHash('sha256').update(bootstrapToken).digest('hex');

  // Define a fictional project response.
  const project = {
    id: projectId,
    name: 'ThreadBridge',
    description: 'Privacy-first context sharing platform',
    createdAt: new Date(),
    updatedAt: new Date(),
    archivedAt: null,
  };

  // Mock database operations.
  const create = jest.fn();
  const findMany = jest.fn();
  const findUnique = jest.fn();

  // Initialize an isolated testing application.
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule, ProjectsModule],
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
        project: {
          create,
          findMany,
        },
        deviceCredential: {
          findUnique,
        },
      })
      .compile();

    app = moduleRef.createNestApplication();

    await app.init();
  });

  // Reset database mocks before each test.
  beforeEach(() => {
    jest.resetAllMocks();

    create.mockResolvedValue(project);
    findMany.mockResolvedValue([project]);

    // Simulate a valid registered device.
    findUnique.mockResolvedValue({
      expiresAt: new Date(Date.now() + 60_000),
      device: {
        id: deviceId,
        ownerId,
        revokedAt: null,
      },
    });
  });

  // Release application resources after testing.
  afterAll(async () => {
    await app?.close();
  });

  it('should create a project for an authenticated device', async () => {
    const response = await request(app.getHttpServer())
      .post('/projects')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({
        name: 'ThreadBridge',
        description: 'Privacy-first context sharing platform',
      })
      .expect(201);

    expect(response.body.id).toBe(projectId);

    // Verify that ownership comes from authentication.
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          ownerId,
          name: 'ThreadBridge',
          description: 'Privacy-first context sharing platform',
        },
      }),
    );
  });

  it('should list active projects belonging to the owner', async () => {
    const response = await request(app.getHttpServer())
      .get('/projects')
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(200);

    expect(response.body).toHaveLength(1);
    expect(response.body[0].id).toBe(projectId);

    // Verify ownership filtering and archive exclusion.
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ownerId,
          archivedAt: null,
        },
      }),
    );
  });

  it('should reject an empty project name', async () => {
    await request(app.getHttpServer())
      .post('/projects')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ name: '   ' })
      .expect(400);

    expect(create).not.toHaveBeenCalled();
  });

  it('should reject an oversized project name', async () => {
    await request(app.getHttpServer())
      .post('/projects')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ name: 'a'.repeat(151) })
      .expect(400);

    expect(create).not.toHaveBeenCalled();
  });

  it('should reject an oversized project description', async () => {
    await request(app.getHttpServer())
      .post('/projects')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({
        name: 'ThreadBridge',
        description: 'a'.repeat(1001),
      })
      .expect(400);

    expect(create).not.toHaveBeenCalled();
  });

  it('should reject client-supplied owner identifiers', async () => {
    await request(app.getHttpServer())
      .post('/projects')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({
        name: 'ThreadBridge',
        ownerId: '550e8400-e29b-41d4-a716-446655440003',
      })
      .expect(400);

    expect(create).not.toHaveBeenCalled();
  });

  it('should reject unauthenticated project requests', async () => {
    await request(app.getHttpServer()).post('/projects').send({ name: 'ThreadBridge' }).expect(401);

    await request(app.getHttpServer()).get('/projects').expect(401);

    expect(create).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('should reject bootstrap credentials without project permissions', async () => {
    await request(app.getHttpServer())
      .post('/projects')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({ name: 'ThreadBridge' })
      .expect(403);

    await request(app.getHttpServer())
      .get('/projects')
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .expect(403);

    expect(create).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it('should reject revoked device credentials', async () => {
    findUnique.mockResolvedValue({
      expiresAt: new Date(Date.now() + 60_000),
      device: {
        id: deviceId,
        ownerId,
        revokedAt: new Date(),
      },
    });

    await request(app.getHttpServer())
      .get('/projects')
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(401);

    expect(findMany).not.toHaveBeenCalled();
  });
});
