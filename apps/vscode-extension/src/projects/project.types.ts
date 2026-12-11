/**
 * Represents a cloud project returned by the Backend API.
 */
export interface Project {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/**
 * Defines the editable project fields.
 */
export interface UpdateProjectInput {
  name?: string;
  description?: string | null;
}
/**
 * Defines the data sent when creating a project.
 */
export interface CreateProjectInput {
  name: string;
  description?: string;
}

/**
 * Isolates local project mappings by authenticated identity.
 */
export interface ProjectScope {
  backendUrl: string;
  ownerId: string;
  deviceId: string;
}

/**
 * Validates project responses received from the Backend.
 */
export function isProject(value: unknown): value is Project {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const project = value as Record<string, unknown>;

  return (
    typeof project.id === 'string' &&
    typeof project.name === 'string' &&
    (project.description === null || typeof project.description === 'string') &&
    typeof project.createdAt === 'string' &&
    typeof project.updatedAt === 'string' &&
    (project.archivedAt === null || typeof project.archivedAt === 'string')
  );
}
