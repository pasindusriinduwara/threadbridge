import { Controller, Get } from '@nestjs/common';

import { AppService } from './app.service';
import { Public } from './auth/decorators/public.decorator';

/**
 * Exposes the generic application root endpoint.
 */
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  /**
   * Returns a public application greeting.
   */
  @Public()
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
