import { isProject } from '../projects/project.types';
import type { CreateProjectInput, Project } from '../projects/project.types';

const REQUEST_TIMEOUT_MS = 30_000;
const REGISTRATION_TIMEOUT_MS = 60_000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Represents a healthy backend response.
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
 * Represents an authenticated device identity.
 */
export interface AuthenticatedDevice {
  principalType: 'device';
  ownerId: string;
  deviceId: string;
  permissions: string[];
}

/**
 * Represents an unsuccessful backend HTTP response.
 */
export class BackendApiError extends Error {
  constructor(public readonly statusCode: number) {
    super(`Backend request failed (HTTP ${statusCode}).`);
    this.name = 'BackendApiError';
  }
}

/**
 * Manages HTTP communication with the ThreadBridge backend.
 */
export class BackendClient {
  constructor(private readonly baseUrl: string) {}

  /**
   * Verifies backend and database availability.
   */
  async checkHealth(): Promise<HealthResponse> {
    const data = await this.request('/health', 'GET');

    if (!this.isRecord(data) || data.status !== 'ok' || data.database !== 'up') {
      throw new Error('Invalid backend health response.');
    }

    return {
      status: data.status,
      database: data.database,
    };
  }

  /**
   * Creates a cloud project using an authenticated device.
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
   * Retrieves the authenticated owner's active projects.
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
   * Registers a device using the owner bootstrap token.
   */
  async registerDevice(bootstrapToken: string, name: string): Promise<DeviceRegistrationResponse> {
    const deviceName = name.trim();

    if (!deviceName || deviceName.length > 100) {
      throw new Error('Invalid device name.');
    }

    const data = await this.request(
      '/devices/register',
      'POST',
      bootstrapToken,
      { name: deviceName },
      REGISTRATION_TIMEOUT_MS,
    );

    // Validate the registration response before trusting credentials.
    if (
      !this.isRecord(data) ||
      typeof data.deviceId !== 'string' ||
      typeof data.name !== 'string' ||
      typeof data.createdAt !== 'string' ||
      typeof data.accessToken !== 'string' ||
      !TOKEN_PATTERN.test(data.accessToken) ||
      data.tokenType !== 'Bearer' ||
      typeof data.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(data.createdAt)) ||
      !Number.isFinite(Date.parse(data.expiresAt)) ||
      Date.parse(data.expiresAt) <= Date.now()
    ) {
      throw new Error('Invalid device registration response.');
    }

    return {
      deviceId: data.deviceId,
      name: data.name,
      createdAt: data.createdAt,
      accessToken: data.accessToken,
      tokenType: data.tokenType,
      expiresAt: data.expiresAt,
    };
  }

  /**
   * Retrieves the authenticated device identity.
   */
  async getAuthenticatedDevice(deviceToken: string): Promise<AuthenticatedDevice> {
    const data = await this.request('/auth/me', 'GET', deviceToken);

    // Ensure the credential represents a device principal.
    if (
      !this.isRecord(data) ||
      data.principalType !== 'device' ||
      typeof data.ownerId !== 'string' ||
      typeof data.deviceId !== 'string' ||
      !Array.isArray(data.permissions) ||
      !data.permissions.every((permission: unknown) => typeof permission === 'string')
    ) {
      throw new Error('Invalid authenticated device response.');
    }

    return {
      principalType: 'device',
      ownerId: data.ownerId,
      deviceId: data.deviceId,
      permissions: data.permissions,
    };
  }

  /**
   * Executes an HTTP request with optional authentication.
   */
  private async request(
    route: string,
    method: 'GET' | 'POST',
    token?: string,
    body?: Record<string, unknown>,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<unknown> {
    const url = new URL(route, this.baseUrl);

    // Reject malformed credentials before sending requests.
    if (token !== undefined && !TOKEN_PATTERN.test(token)) {
      throw new Error('Invalid access token format.');
    }

    // Prevent credentials from being sent over insecure remote connections.
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
      throw new Error('Insecure backend connection.');
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Cache-Control': 'no-store',
    };

    if (token !== undefined) {
      headers.Authorization = `Bearer ${token}`;
    }

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const signal = AbortSignal.timeout(timeoutMs);

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal,
      });

      // Preserve the HTTP status without exposing response details.
      if (!response.ok) {
        throw new BackendApiError(response.status);
      }

      return await response.json();
    } catch (error: unknown) {
      if (signal.aborted) {
        throw new Error('Backend connection timed out.');
      }

      if (error instanceof BackendApiError) {
        throw error;
      }

      if (error instanceof SyntaxError) {
        throw new Error('Invalid backend JSON response.');
      }

      throw new Error('Unable to connect to the ThreadBridge backend.');
    }
  }

  /**
   * Checks whether a value is a structured response object.
   */
  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
