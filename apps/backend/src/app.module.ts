import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { AppController } from './app.controller';
import { AppService } from './app.service';

import { validateEnv } from './config/env.validation';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';

/**
 * Root application module for ThreadBridge.
 */
@Module({
  imports: [
    // Load and validate environment variables.
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      cache: true,
      validate: validateEnv,
    }),

    // Register database infrastructure.
    PrismaModule,

    // Register application health monitoring.
    HealthModule,
  ],

  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
