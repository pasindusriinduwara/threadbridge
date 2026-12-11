import type { Request } from 'express';

export type PrincipalType = 'owner-admin' | 'device' | 'mcp';

export type Permission =
  | 'auth:read-self'
  | 'device:register'
  | 'device:revoke'
  | 'project:create'
  | 'project:read'
  | 'project:update'
  | 'project:archive'
  | 'context:read'
  | 'context:write'
  | 'instruction:submit'
  | 'instruction:poll'
  | 'result:read'
  | 'result:write';

interface BaseAuthContext {
  ownerId: string;
  permissions: readonly Permission[];
}

export type AuthContext = BaseAuthContext &
  (
    | { principalType: 'owner-admin' }
    | { principalType: 'device'; deviceId: string }
    | { principalType: 'mcp'; subject: string }
  );

export type AuthenticatedRequest = Request & {
  auth?: AuthContext;
};
