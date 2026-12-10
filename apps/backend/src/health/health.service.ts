import { Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

/**
 * Represents the backend readiness status.
 */
export interface HealthStatus {
  status: 'ok' | 'error';
  database: 'up' | 'down';
}

@Injectable()
export class HealthService {
  private readonly healthTimeoutMs = 10000;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Checks whether the application can communicate
   * with the database.
   */
  async check(): Promise<HealthStatus> {
    let timeout: ReturnType<typeof setTimeout> | undefined;

    try {
      // Prevent health requests from waiting indefinitely.
      const deadline = new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          reject(new Error('Database health check timed out'));
        }, this.healthTimeoutMs);
      });

      // Execute a lightweight, read-only database query.
      await Promise.race([this.prisma.$queryRaw`SELECT 1`, deadline]);

      return {
        status: 'ok',
        database: 'up',
      };
    } catch {
      // Return a safe response without exposing database errors.
      return {
        status: 'error',
        database: 'down',
      };
    } finally {
      // Release the health check timer.
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
    }
  }
}
