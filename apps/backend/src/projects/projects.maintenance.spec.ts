import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createHash } from 'node:crypto';
import request from 'supertest';

import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsModule } from './projects.module';

describe('Project Maintenance (integration)', () => {
  let app: INestApplication;

  const ownerId = '550e8400-e29b-41d4-a716-446655440000';
  const deviceId = '550e8400-e29b-41d4-a716-446655440001';
  const projectId = '550e8400-e29b-41d4-a716-446655440002';

  const bootstrapToken = Buffer.alloc(32, 1).toString('base64url');

  const deviceToken = Buffer.alloc(32, 3).toString('base64url');

  const bootstrapHash = createHash('sha256').update(bootstrapToken).digest('hex');

  const project = {
    id: projectId,
    name: 'ThreadBridge',
    description: 'Original description',
    createdAt: new Date(),
    updatedAt: new Date(),
    archivedAt: null,
  };

  const archivedProject = {
    ...project,
    archivedAt: new Date(),
  };

  const updateManyAndReturn = jest.fn();
  const findFirst = jest.fn();
  const findUnique = jest.fn();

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
          updateManyAndReturn,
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
    jest.resetAllMocks();

    updateManyAndReturn.mockResolvedValue([project]);
    findFirst.mockResolvedValue(null);

    // Simulate an authenticated registered device.
    findUnique.mockResolvedValue({
      expiresAt: new Date(Date.now() + 60_000),
      device: {
        id: deviceId,
        ownerId,
        revokedAt: null,
      },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('should update an owner-scoped active project', async () => {
    updateManyAndReturn.mockResolvedValue([
      {
        ...project,
        name: 'Updated ThreadBridge',
      },
    ]);

    const response = await request(app.getHttpServer())
      .patch(`/projects/${projectId}`)
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ name: ' Updated ThreadBridge ' })
      .expect(200);

    expect(response.body.name).toBe('Updated ThreadBridge');

    expect(updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: projectId,
          ownerId,
          archivedAt: null,
        },
        data: {
          name: 'Updated ThreadBridge',
        },
      }),
    );
  });

  it('should allow clearing the project description', async () => {
    updateManyAndReturn.mockResolvedValue([
      {
        ...project,
        description: null,
      },
    ]);

    await request(app.getHttpServer())
      .patch(`/projects/${projectId}`)
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ description: null })
      .expect(200);

    expect(updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          description: null,
        },
      }),
    );
  });

  it('should reject invalid project updates', async () => {
    for (const body of [
      {},
      { name: '   ' },
      { name: null },
      { ownerId },
      { archivedAt: new Date().toISOString() },
    ]) {
      await request(app.getHttpServer())
        .patch(`/projects/${projectId}`)
        .set('Authorization', `Bearer ${deviceToken}`)
        .send(body)
        .expect(400);
    }

    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('should reject updates to unavailable projects', async () => {
    updateManyAndReturn.mockResolvedValue([]);

    await request(app.getHttpServer())
      .patch(`/projects/${projectId}`)
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ name: 'Updated project' })
      .expect(404);
  });

  it('should archive a project without deleting it', async () => {
    updateManyAndReturn.mockResolvedValue([archivedProject]);

    const response = await request(app.getHttpServer())
      .patch(`/projects/${projectId}/archive`)
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(200);

    expect(response.body.archivedAt).toBe(archivedProject.archivedAt.toISOString());

    expect(updateManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: projectId,
          ownerId,
          archivedAt: null,
        },
        data: {
          archivedAt: expect.any(Date),
        },
      }),
    );
  });

  it('should preserve an existing archive timestamp', async () => {
    updateManyAndReturn.mockResolvedValue([]);
    findFirst.mockResolvedValue(archivedProject);

    const response = await request(app.getHttpServer())
      .patch(`/projects/${projectId}/archive`)
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(200);

    expect(response.body.archivedAt).toBe(archivedProject.archivedAt.toISOString());

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: projectId,
          ownerId,
          archivedAt: {
            not: null,
          },
        },
      }),
    );
  });

  it('should reject archiving an unavailable project', async () => {
    updateManyAndReturn.mockResolvedValue([]);

    await request(app.getHttpServer())
      .patch(`/projects/${projectId}/archive`)
      .set('Authorization', `Bearer ${deviceToken}`)
      .expect(404);
  });

  it('should reject invalid project identifiers', async () => {
    await request(app.getHttpServer())
      .patch('/projects/invalid-id')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ name: 'Updated project' })
      .expect(400);

    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('should reject bootstrap tokens without permissions', async () => {
    await request(app.getHttpServer())
      .patch(`/projects/${projectId}`)
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .send({ name: 'Updated project' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/projects/${projectId}/archive`)
      .set('Authorization', `Bearer ${bootstrapToken}`)
      .expect(403);

    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });
});
