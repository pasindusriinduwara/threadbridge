import {
  Body,
  Controller,
  ForbiddenException,
  Header,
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

    // Use the verified owner identity rather than client input.
    return this.devicesService.register(request.auth.ownerId, dto);
  }
}
