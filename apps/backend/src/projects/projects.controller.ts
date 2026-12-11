import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';

import type { AuthenticatedRequest } from '../auth/auth.types';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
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

    return this.projectsService.create(request.auth.ownerId, dto);
  }

  /**
   * Lists active projects belonging to the owner.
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

  /**
   * Updates an active project.
   */
  @Patch(':projectId')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('project:update')
  async update(
    @Req() request: AuthenticatedRequest,
    @Param('projectId', new ParseUUIDPipe({ version: '4' }))
    projectId: string,
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    dto: UpdateProjectDto,
  ) {
    if (!request.auth) {
      throw new UnauthorizedException();
    }

    return this.projectsService.update(request.auth.ownerId, projectId, dto);
  }

  /**
   * Archives a project without deleting its data.
   */
  @Patch(':projectId/archive')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('project:archive')
  async archive(
    @Req() request: AuthenticatedRequest,
    @Param('projectId', new ParseUUIDPipe({ version: '4' }))
    projectId: string,
  ) {
    if (!request.auth) {
      throw new UnauthorizedException();
    }

    return this.projectsService.archive(request.auth.ownerId, projectId);
  }
}
