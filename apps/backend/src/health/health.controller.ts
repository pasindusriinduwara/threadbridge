import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';

import { HealthService } from './health.service';
import type { HealthStatus } from './health.service';

/**
 * Exposes application liveness and readiness endpoints.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /**
   * Checks whether the HTTP application is running.
   */
  @Get('live')
  @Header('Cache-Control', 'no-store')
  liveness(): { status: 'ok' } {
    return {
      status: 'ok',
    };
  }

  /**
   * Checks application readiness and database availability.
   */
  @Get()
  @Header('Cache-Control', 'no-store')
  async readiness(): Promise<HealthStatus> {
    const result = await this.healthService.check();

    // Return HTTP 503 when the database is unavailable.
    if (result.status === 'error') {
      throw new ServiceUnavailableException(result);
    }

    return result;
  }
}
