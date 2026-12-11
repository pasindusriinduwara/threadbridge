import {
  Body,
  Controller,
  ForbiddenException,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  ValidationPipe,
} from '@nestjs/common';

import type { AuthenticatedRequest } from '../auth/auth.types';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { DevicesService } from './devices.service';
import { RegisterDeviceDto } from './dto/register-device.dto';

/**
 * Exposes protected device management endpoints.
 */
@Controller('devices')
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  /**
   * Registers a trusted device for the authenticated owner.
   */
  @Post('register')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('device:register')
  async register(
    @Req() request: AuthenticatedRequest,
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    dto: RegisterDeviceDto,
  ) {
    // Restrict registration to the authenticated owner.
    if (request.auth?.principalType !== 'owner-admin') {
      throw new ForbiddenException();
    }

    return this.devicesService.register(request.auth.ownerId, dto);
  }

  /**
   * Revokes an existing trusted device.
   */
  @Patch(':deviceId/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('device:revoke')
  async revoke(
    @Req() request: AuthenticatedRequest,
    @Param('deviceId', new ParseUUIDPipe({ version: '4' }))
    deviceId: string,
  ): Promise<void> {
    // Restrict device revocation to the authenticated owner.
    if (request.auth?.principalType !== 'owner-admin') {
      throw new ForbiddenException();
    }

    // Use the verified owner identity from the authentication guard.
    await this.devicesService.revoke(request.auth.ownerId, deviceId);
  }
}
