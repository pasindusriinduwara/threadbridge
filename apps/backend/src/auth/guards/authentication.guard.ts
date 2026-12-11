import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';

import { AuthService } from '../auth.service';
import type { AuthenticatedRequest, Permission } from '../auth.types';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';

/**
 * Authenticates HTTP requests and enforces route permissions.
 */
@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    // Retrieve the security policy of the current route.
    const isPublic = this.reflector.get<boolean>(IS_PUBLIC_KEY, context.getHandler());

    const requiredPermissions = this.reflector.get<Permission[]>(
      PERMISSIONS_KEY,
      context.getHandler(),
    );

    // Reject conflicting public and protected route policies.
    if (isPublic === true && requiredPermissions !== undefined) {
      throw new ForbiddenException();
    }

    // Allow explicitly public routes without authentication.
    if (isPublic === true) {
      return true;
    }

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const response = http.getResponse<Response>();

    // Extract the bearer token from the authorization header.
    const token = this.extractBearerToken(request.headers.authorization);

    if (!token) {
      return this.rejectUnauthorized(response);
    }

    // Authenticate the supplied bootstrap credential.
    const auth = this.authService.authenticateBootstrapToken(token);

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

    // Attach the verified identity to the request.
    request.auth = auth;

    return true;
  }

  /**
   * Extracts a bootstrap bearer token from the authorization header.
   */
  private extractBearerToken(authorization: string | undefined): string | null {
    if (typeof authorization !== 'string') {
      return null;
    }

    const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization);

    return match?.[1] ?? null;
  }

  /**
   * Rejects authentication failures without exposing credential details.
   */
  private rejectUnauthorized(response: Response): never {
    response.setHeader('WWW-Authenticate', 'Bearer realm="ThreadBridge"');

    throw new UnauthorizedException();
  }
}
