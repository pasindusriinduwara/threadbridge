import { Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import type { CreateProjectDto } from './dto/create-project.dto';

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
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        archivedAt: true,
      },
    });
  }

  /**
   * Retrieves active projects belonging to the authenticated owner.
   */
  async findAll(ownerId: string) {
    return this.prisma.project.findMany({
      where: {
        ownerId,
        archivedAt: null,
      },
      select: {
        id: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        archivedAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
  }
}
