import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';

import type { EnvironmentVariables } from '../config/env.validation';
import type { AuthContext, Permission } from './auth.types';

/**
 * Defines the restricted permissions of the owner bootstrap credential.
 */
const BOOTSTRAP_PERMISSIONS: readonly Permission[] = [
  'auth:read-self',
  'device:register',
  'device:revoke',
];

/**
 * Provides authentication services for ThreadBridge principals.
 */
@Injectable()
export class AuthService {
  private readonly ownerId: string;
  private readonly bootstrapTokenHash: Buffer;

  constructor(configService: ConfigService<EnvironmentVariables, true>) {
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
}
