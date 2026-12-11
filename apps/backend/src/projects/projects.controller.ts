import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Req,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';

import type { AuthenticatedRequest } from '../auth/auth.types';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CreateProjectDto } from './dto/create-project.dto';
import { ProjectsService } from './projects.service';

/**
 * Exposes protected project management endpoints.
 */
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  /**
   * Creates a project for the authenticated owner.
   */
  @Post()
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('project:create')
  async create(
    @Req() request: AuthenticatedRequest,
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    dto: CreateProjectDto,
  ) {
    if (!request.auth) {
      throw new UnauthorizedException();
    }

    // Use the verified owner identity.
    return this.projectsService.create(request.auth.ownerId, dto);
  }

  /**
   * Lists active projects belonging to the authenticated owner.
   */
  @Get()
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('project:read')
  async findAll(@Req() request: AuthenticatedRequest) {
    if (!request.auth) {
      throw new UnauthorizedException();
    }

    return this.projectsService.findAll(request.auth.ownerId);
  }
}
