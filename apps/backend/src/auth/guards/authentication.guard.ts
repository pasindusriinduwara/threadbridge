import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';

import { AuthService } from '../auth.service';
import type { AuthContext, AuthenticatedRequest, Permission } from '../auth.types';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';

/**
 * Authenticates requests and enforces route permissions.
 */
@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Retrieve route security metadata.
    const isPublic = this.reflector.get<boolean>(IS_PUBLIC_KEY, context.getHandler());

    const requiredPermissions = this.reflector.get<Permission[]>(
      PERMISSIONS_KEY,
      context.getHandler(),
    );

    // Reject conflicting security policies.
    if (isPublic === true && requiredPermissions !== undefined) {
      throw new ForbiddenException();
    }

    // Allow explicitly public routes.
    if (isPublic === true) {
      return true;
    }

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();

    const token = this.extractBearerToken(request.headers.authorization);

    if (!token) {
      return this.rejectUnauthorized(response);
    }

    // Authenticate the bootstrap or device credential.
    const auth = await this.authenticateToken(token);

    if (!auth) {
      return this.rejectUnauthorized(response);
    }

    // Deny routes without an explicit permission policy.
    if (!requiredPermissions?.length) {
      throw new ForbiddenException();
    }

    // Require every declared permission.
    const hasPermission = requiredPermissions.every((permission) =>
      auth.permissions.includes(permission),
    );

    if (!hasPermission) {
      throw new ForbiddenException();
    }

    // Attach the verified principal to the request.
    request.auth = auth;

    return true;
  }

  /**
   * Authenticates supported opaque credentials.
   */
  private async authenticateToken(token: string): Promise<AuthContext | null> {
    // Check the owner bootstrap credential first.
    const bootstrapAuth = this.authService.authenticateBootstrapToken(token);

    if (bootstrapAuth) {
      return bootstrapAuth;
    }

    try {
      // Attempt authentication using a registered device credential.
      return await this.authService.authenticateDeviceToken(token);
    } catch {
      // Fail securely when database authentication is unavailable.
      throw new ServiceUnavailableException('Authentication temporarily unavailable');
    }
  }

  /**
   * Extracts a supported bearer token.
   */
  private extractBearerToken(authorization: string | undefined): string | null {
    if (typeof authorization !== 'string') {
      return null;
    }

    const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization);

    return match?.[1] ?? null;
  }

  /**
   * Rejects invalid authentication credentials.
   */
  private rejectUnauthorized(response: Response): never {
    response.setHeader('WWW-Authenticate', 'Bearer realm="ThreadBridge"');

    throw new UnauthorizedException();
  }
}
