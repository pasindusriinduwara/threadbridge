import { Injectable, NotFoundException } from '@nestjs/common';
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
   * Revokes a registered device belonging to the authenticated owner.
   */
  async revoke(ownerId: string, deviceId: string): Promise<void> {
    // Revoke the device only if it belongs to the owner and is active.
    const result = await this.prisma.device.updateMany({
      where: {
        id: deviceId,
        ownerId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });

    if (result.count > 0) {
      return;
    }

    // Check whether the device has already been revoked.
    const device = await this.prisma.device.findFirst({
      where: {
        id: deviceId,
        ownerId,
      },
      select: {
        id: true,
      },
    });

    // Do not disclose devices belonging to other owners.
    if (!device) {
      throw new NotFoundException('Device not found.');
    }
  }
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
