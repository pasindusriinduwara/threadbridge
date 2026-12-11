import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';

import { Public } from '../auth/decorators/public.decorator';
import { HealthService } from './health.service';
import type { HealthStatus } from './health.service';

/**
 * Exposes public application health monitoring endpoints.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /**
   * Checks whether the HTTP application is running.
   */
  @Public()
  @Get('live')
  @Header('Cache-Control', 'no-store')
  liveness(): { status: 'ok' } {
    return {
      status: 'ok',
    };
  }

  /**
   * Checks application readiness and database connectivity.
   */
  @Public()
  @Get()
  @Header('Cache-Control', 'no-store')
  async readiness(): Promise<HealthStatus> {
    const result = await this.healthService.check();

    // Report service unavailability when the database check fails.
    if (result.status === 'error') {
      throw new ServiceUnavailableException(result);
    }

    return result;
  }
}
