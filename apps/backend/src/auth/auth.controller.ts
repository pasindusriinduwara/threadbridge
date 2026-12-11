import { Controller, Get, Header, Req, UnauthorizedException } from '@nestjs/common';

import type { AuthContext, AuthenticatedRequest } from './auth.types';
import { RequirePermissions } from './decorators/permissions.decorator';

/**
 * Exposes endpoints for authenticated identity verification.
 */
@Controller('auth')
export class AuthController {
  /**
   * Returns the verified identity of the current client.
   */
  @Get('me')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('auth:read-self')
  getCurrentIdentity(@Req() request: AuthenticatedRequest): AuthContext {
    // Reject requests without a verified authentication context.
    if (!request.auth) {
      throw new UnauthorizedException();
    }

    // Return verified identity information without exposing credentials.
    return request.auth;
  }
}
