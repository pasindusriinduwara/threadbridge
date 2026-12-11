import { isProject } from '../projects/project.types';
import type { CreateProjectInput, Project, UpdateProjectInput } from '../projects/project.types';

const REQUEST_TIMEOUT_MS = 30_000;
const REGISTRATION_TIMEOUT_MS = 60_000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Represents the Backend health response.
 */
export interface HealthResponse {
  status: 'ok';
  database: 'up';
}

/**
 * Represents a successful device registration.
 */
export interface DeviceRegistrationResponse {
  deviceId: string;
  name: string;
  createdAt: string;
  accessToken: string;
  tokenType: 'Bearer';
  expiresAt: string;
}

/**
 * Represents the authenticated device identity.
 */
export interface AuthenticatedDevice {
  principalType: 'device';
  ownerId: string;
  deviceId: string;
  permissions: string[];
}

/**
 * Represents an unsuccessful Backend HTTP response.
 */
export class BackendApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'BackendApiError';
  }
}

/**
 * Handles secure communication with the ThreadBridge Backend.
 */
export class BackendClient {
  constructor(private readonly baseUrl: string) {}

  /**
   * Checks Backend and database availability.
   */
  async checkHealth(): Promise<HealthResponse> {
    const result = await this.request('/health', 'GET');

    if (!this.isRecord(result) || result.status !== 'ok' || result.database !== 'up') {
      throw new Error('Invalid Backend health response.');
    }

    return {
      status: 'ok',
      database: 'up',
    };
  }

  /**
   * Registers a new device using the owner bootstrap token.
   */
  async registerDevice(bootstrapToken: string, name: string): Promise<DeviceRegistrationResponse> {
    const deviceName = name.trim();

    if (!deviceName || deviceName.length > 100) {
      throw new Error('Invalid device name.');
    }

    const result = await this.request(
      '/devices/register',
      'POST',
      bootstrapToken,
      {
        name: deviceName,
      },
      REGISTRATION_TIMEOUT_MS,
    );

    if (
      !this.isRecord(result) ||
      typeof result.deviceId !== 'string' ||
      typeof result.name !== 'string' ||
      typeof result.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(result.createdAt)) ||
      typeof result.accessToken !== 'string' ||
      !TOKEN_PATTERN.test(result.accessToken) ||
      result.tokenType !== 'Bearer' ||
      typeof result.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(result.expiresAt)) ||
      Date.parse(result.expiresAt) <= Date.now()
    ) {
      throw new Error('Invalid device registration response.');
    }

    return {
      deviceId: result.deviceId,
      name: result.name,
      createdAt: result.createdAt,
      accessToken: result.accessToken,
      tokenType: 'Bearer',
      expiresAt: result.expiresAt,
    };
  }

  /**
   * Retrieves the authenticated device identity and permissions.
   */
  async getAuthenticatedDevice(token: string): Promise<AuthenticatedDevice> {
    const result = await this.request('/auth/me', 'GET', token);

    if (
      !this.isRecord(result) ||
      result.principalType !== 'device' ||
      typeof result.ownerId !== 'string' ||
      typeof result.deviceId !== 'string' ||
      !Array.isArray(result.permissions)
    ) {
      throw new Error('Invalid device authentication response.');
    }

    const permissions: unknown[] = result.permissions;

    if (!permissions.every((permission): permission is string => typeof permission === 'string')) {
      throw new Error('Invalid device permissions.');
    }

    return {
      principalType: 'device',
      ownerId: result.ownerId,
      deviceId: result.deviceId,
      permissions,
    };
  }

  /**
   * Creates a cloud project for the authenticated owner.
   */
  async createProject(token: string, input: CreateProjectInput): Promise<Project> {
    const result = await this.request('/projects', 'POST', token, {
      name: input.name,
      description: input.description,
    });

    if (!isProject(result)) {
      throw new Error('Invalid project creation response.');
    }

    return result;
  }

  /**
   * Retrieves active projects belonging to the owner.
   */
  async listProjects(token: string): Promise<Project[]> {
    const result = await this.request('/projects', 'GET', token);

    if (!Array.isArray(result)) {
      throw new Error('Invalid project listing response.');
    }

    const projects: unknown[] = result;

    if (!projects.every(isProject)) {
      throw new Error('Invalid project data.');
    }

    return projects;
  }

  /**
   * Updates an existing active cloud project.
   */
  async updateProject(
    token: string,
    projectId: string,
    input: UpdateProjectInput,
  ): Promise<Project> {
    const result = await this.request(
      `/projects/${encodeURIComponent(projectId)}`,
      'PATCH',
      token,
      {
        name: input.name,
        description: input.description,
      },
    );

    if (!isProject(result) || result.id !== projectId || result.archivedAt !== null) {
      throw new Error('Invalid project update response.');
    }

    return result;
  }

  /**
   * Archives a cloud project without deleting its data.
   */
  async archiveProject(token: string, projectId: string): Promise<Project> {
    const result = await this.request(
      `/projects/${encodeURIComponent(projectId)}/archive`,
      'PATCH',
      token,
    );

    if (!isProject(result) || result.id !== projectId || result.archivedAt === null) {
      throw new Error('Invalid project archive response.');
    }

    return result;
  }

  /**
   * Executes a secure HTTP request to the Backend.
   */
  private async request(
    route: string,
    method: 'GET' | 'POST' | 'PATCH',
    token?: string,
    body?: Record<string, unknown>,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<unknown> {
    const url = new URL(route, this.baseUrl);

    // Allow HTTP only for local development.
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
      throw new Error('Backend connections require HTTPS outside local development.');
    }

    // Prevent requests from leaving the configured Backend origin.
    if (url.origin !== new URL(this.baseUrl).origin || url.username || url.password) {
      throw new Error('Invalid Backend request URL.');
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Cache-Control': 'no-store',
    };

    // Attach credentials only after validating their format.
    if (token !== undefined) {
      if (!TOKEN_PATTERN.test(token)) {
        throw new Error('Invalid access token format.');
      }

      headers.Authorization = `Bearer ${token}`;
    }

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        throw new BackendApiError(
          response.status,
          `Backend request failed with status ${response.status}.`,
        );
      }

      const result: unknown = await response.json();

      return result;
    } catch (error) {
      if (error instanceof BackendApiError) {
        throw error;
      }

      if (error instanceof Error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') {
          throw new Error('Backend request timed out.');
        }

        if (error instanceof SyntaxError) {
          throw new Error('Invalid Backend JSON response.');
        }
      }

      throw new Error('Unable to connect to the ThreadBridge Backend.');
    }
  }

  /**
   * Checks whether a response is a non-null object.
   */
  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
