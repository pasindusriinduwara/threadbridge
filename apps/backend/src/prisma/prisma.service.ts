import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../generated/prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(configService: ConfigService) {
    const connectionString = configService.getOrThrow<string>('DATABASE_URL');

    const url = new URL(connectionString);

    url.searchParams.set('sslmode', 'verify-full');

    const adapter = new PrismaPg({
      connectionString: url.toString(),
      max: 5,
      connectionTimeoutMillis: 20000,
      enableChannelBinding: true,
    });

    super({ adapter });
  }

  /**
   * Initialize Prisma and verify database connectivity.
   */
  /**
   * Establishes and verifies database connectivity
   * during application initialization.
   */
  async onModuleInit(): Promise<void> {
    try {
      this.logger.log('Connecting to database...');

      await this.$connect();

      // Verify database connectivity using a lightweight query.
      await this.$queryRaw`SELECT 1`;

      this.logger.log('Database connection verified');
    } catch (error: unknown) {
      // Log only the error type to avoid exposing sensitive details.
      const errorType = error instanceof Error ? error.name : 'UnknownError';

      this.logger.error(`Database initialization failed: ${errorType}`);

      // Release database resources after a failed initialization.
      await this.$disconnect().catch(() => undefined);

      // Prevent the application from starting without database access.
      throw new Error('Database initialization failed');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();

    this.logger.log('Database connection closed');
  }
}
