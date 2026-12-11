import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import type { CreateProjectDto } from './dto/create-project.dto';
import type { UpdateProjectDto } from './dto/update-project.dto';

// Defines the public fields returned by project operations.
const PROJECT_SELECT = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  archivedAt: true,
} as const;

/**
 * Manages owner-scoped cloud projects.
 */
@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates a project for the authenticated owner.
   */
  async create(ownerId: string, dto: CreateProjectDto) {
    return this.prisma.project.create({
      data: {
        ownerId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
      },
      select: PROJECT_SELECT,
    });
  }

  /**
   * Retrieves active projects belonging to the owner.
   */
  async findAll(ownerId: string) {
    return this.prisma.project.findMany({
      where: {
        ownerId,
        archivedAt: null,
      },
      select: PROJECT_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }

  /**
   * Updates an active project belonging to the owner.
   */
  async update(ownerId: string, projectId: string, dto: UpdateProjectDto) {
    if (dto.name === undefined && dto.description === undefined) {
      throw new BadRequestException('At least one project field must be provided.');
    }

    const data: {
      name?: string;
      description?: string | null;
    } = {};

    if (dto.name !== undefined) {
      data.name = dto.name.trim();
    }

    if (dto.description !== undefined) {
      data.description = dto.description?.trim() || null;
    }

    // Apply ownership and archive restrictions in the update query.
    const projects = await this.prisma.project.updateManyAndReturn({
      where: {
        id: projectId,
        ownerId,
        archivedAt: null,
      },
      data,
      select: PROJECT_SELECT,
    });

    const project = projects[0];

    if (!project) {
      throw new NotFoundException('Project not found.');
    }

    return project;
  }

  /**
   * Archives a project without permanently deleting its data.
   */
  async archive(ownerId: string, projectId: string) {
    const projects = await this.prisma.project.updateManyAndReturn({
      where: {
        id: projectId,
        ownerId,
        archivedAt: null,
      },
      data: {
        archivedAt: new Date(),
      },
      select: PROJECT_SELECT,
    });

    const archivedProject = projects[0];

    if (archivedProject) {
      return archivedProject;
    }

    // Return an already archived project without changing its timestamp.
    const existingProject = await this.prisma.project.findFirst({
      where: {
        id: projectId,
        ownerId,
        archivedAt: {
          not: null,
        },
      },
      select: PROJECT_SELECT,
    });

    if (!existingProject) {
      throw new NotFoundException('Project not found.');
    }

    return existingProject;
  }
}
