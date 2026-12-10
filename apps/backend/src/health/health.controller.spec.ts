import { Test, TestingModule } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';

import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { PrismaService } from '../prisma/prisma.service';

describe('HealthController', () => {
  let controller: HealthController;
  let moduleRef: TestingModule;

  // Mock database queries to avoid external database calls.
  const queryRaw = jest.fn();

  beforeEach(async () => {
    queryRaw.mockReset();

    moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        {
          provide: PrismaService,
          useValue: {
            $queryRaw: queryRaw,
          },
        },
      ],
    }).compile();

    controller = moduleRef.get(HealthController);
  });

  afterEach(async () => {
    // Release testing module resources.
    await moduleRef.close();
  });

  it('should return a successful liveness status', () => {
    expect(controller.liveness()).toEqual({
      status: 'ok',
    });

    // Liveness must not depend on the database.
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('should return a healthy readiness status', async () => {
    queryRaw.mockResolvedValue([{ ok: 1 }]);

    await expect(controller.readiness()).resolves.toEqual({
      status: 'ok',
      database: 'up',
    });
  });

  it('should reject readiness when the database fails', async () => {
    queryRaw.mockRejectedValue(new Error('Database unavailable'));

    await expect(controller.readiness()).rejects.toMatchObject({
      status: 503,
      response: {
        status: 'error',
        database: 'down',
      },
    });
  });

  it('should return a safe error when the database is unavailable', async () => {
    queryRaw.mockRejectedValue(new Error('Internal database connection error'));

    await expect(controller.readiness()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
