import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';

import { PrismaService } from '../prisma/prisma.service';
import type { RegisterDeviceDto } from './dto/register-device.dto';

const TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Manages trusted device registration.
 */
@Injectable()
export class DevicesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registers a trusted device and issues its access token.
   */
  async register(ownerId: string, dto: RegisterDeviceDto) {
    // Generate a cryptographically secure device token.
    const accessToken = randomBytes(32).toString('base64url');

    // Store only the SHA-256 hash of the credential.
    const tokenHash = createHash('sha256').update(accessToken).digest('hex');

    const expiresAt = new Date(Date.now() + TOKEN_LIFETIME_MS);

    const device = await this.prisma.$transaction(
      async (tx) => {
        // Initialize the owner if not already registered.
        await tx.owner.createMany({
          data: [{ id: ownerId }],
          skipDuplicates: true,
        });

        // Register the device and credential atomically.
        return tx.device.create({
          data: {
            ownerId,
            name: dto.name.trim(),
            credential: {
              create: {
                tokenHash,
                expiresAt,
              },
            },
          },
          select: {
            id: true,
            name: true,
            createdAt: true,
          },
        });
      },
      {
        // Allow additional time for remote database connections.
        maxWait: 20000,
        timeout: 15000,
      },
    );

    return {
      deviceId: device.id,
      name: device.name,
      createdAt: device.createdAt,
      accessToken,
      tokenType: 'Bearer',
      expiresAt,
    };
  }
}
