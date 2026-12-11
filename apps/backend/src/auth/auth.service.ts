import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';

import type { EnvironmentVariables } from '../config/env.validation';
import type { AuthContext, Permission } from './auth.types';
import { PrismaService } from '../prisma/prisma.service';
/**
 * Defines the restricted permissions of the owner bootstrap credential.
 */
/**
 * Defines the permissions granted to trusted devices.
 */

const BOOTSTRAP_PERMISSIONS: readonly Permission[] = [
  'auth:read-self',
  'device:register',
  'device:revoke',
];

const DEVICE_PERMISSIONS: readonly Permission[] = [
  'auth:read-self',
  'project:create',
  'project:read',
  'context:read',
  'context:write',
  'instruction:poll',
  'result:read',
  'result:write',
  'project:update',
  'project:archive',
];
/**
 * Provides authentication services for ThreadBridge principals.
 */
@Injectable()
export class AuthService {
  private readonly ownerId: string;
  private readonly bootstrapTokenHash: Buffer;

  constructor(
    configService: ConfigService<EnvironmentVariables, true>,
    private readonly prisma: PrismaService,
  ) {
    // Load the validated owner identity.
    this.ownerId = configService.getOrThrow('AUTH_OWNER_ID', {
      infer: true,
    });

    // Retrieve the stored credential hash as a string.
    const storedHash = configService.getOrThrow<string>('AUTH_BOOTSTRAP_TOKEN_HASH');

    // Convert the hexadecimal hash into a binary buffer.
    this.bootstrapTokenHash = Buffer.from(storedHash, 'hex');
  }

  /**
   * Verifies an owner bootstrap token and returns its authentication context.
   *
   * Returns null when the supplied credential is invalid.
   */
  authenticateBootstrapToken(token: string): AuthContext | null {
    // Reject credentials that do not match the expected token format.
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return null;
    }

    // Generate a SHA-256 hash of the supplied credential.
    const suppliedHash = createHash('sha256').update(token, 'utf8').digest();

    // Ensure both buffers have equal lengths before comparison.
    if (suppliedHash.length !== this.bootstrapTokenHash.length) {
      return null;
    }

    // Compare the credential hashes using a timing-safe operation.
    const isValid = timingSafeEqual(suppliedHash, this.bootstrapTokenHash);

    if (!isValid) {
      return null;
    }

    // Construct the authentication context from trusted server values.
    return {
      principalType: 'owner-admin',
      ownerId: this.ownerId,
      permissions: [...BOOTSTRAP_PERMISSIONS],
    };
  }

  /**
   * Authenticates a registered device using its access token.
   */
  async authenticateDeviceToken(token: string): Promise<AuthContext | null> {
    // Reject malformed credentials.
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return null;
    }

    // Generate the credential hash for database lookup.
    const tokenHash = createHash('sha256').update(token).digest('hex');

    const credential = await this.prisma.deviceCredential.findUnique({
      where: { tokenHash },
      include: { device: true },
    });

    // Reject unknown credentials.
    if (!credential) {
      return null;
    }

    // Reject expired credentials.
    if (credential.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    // Reject revoked devices.
    if (credential.device.revokedAt !== null) {
      return null;
    }

    // Ensure the device belongs to the configured owner.
    if (credential.device.ownerId !== this.ownerId) {
      return null;
    }

    // Construct the verified device identity.
    return {
      principalType: 'device',
      ownerId: credential.device.ownerId,
      deviceId: credential.device.id,
      permissions: [...DEVICE_PERMISSIONS],
    };
  }
}
