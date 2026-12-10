import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

/**
 * Encapsulates application health monitoring.
 */
@Module({
  // Reuse the existing database infrastructure.
  imports: [PrismaModule],

  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
