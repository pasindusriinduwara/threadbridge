import type { Request } from 'express';

/**
 * Identifies supported authentication principal categories.
 */
export type PrincipalType = 'owner-admin' | 'device' | 'mcp';

/**
 * Defines the application permissions supported by ThreadBridge.
 */
export type Permission =
  | 'auth:read-self'
  | 'device:register'
  | 'device:revoke'
  | 'project:create'
  | 'project:read'
  | 'context:read'
  | 'context:write'
  | 'instruction:submit'
  | 'instruction:poll'
  | 'result:read'
  | 'result:write';

/**
 * Defines the shared properties of an authenticated principal.
 */
interface BaseAuthContext {
  ownerId: string;
  permissions: readonly Permission[];
}

/**
 * Represents a verified client identity without exposing credentials.
 */
export type AuthContext = BaseAuthContext &
  (
    | {
        principalType: 'owner-admin';
      }
    | {
        principalType: 'device';
        deviceId: string;
      }
    | {
        principalType: 'mcp';
        subject: string;
      }
  );

/**
 * Extends the HTTP request with verified authentication information.
 */
export type AuthenticatedRequest = Request & {
  auth?: AuthContext;
};
