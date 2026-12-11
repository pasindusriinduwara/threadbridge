import { SetMetadata } from '@nestjs/common';

import type { Permission } from '../auth.types';

/**
 * Metadata key used to identify required route permissions.
 */
export const PERMISSIONS_KEY = 'threadbridge:permissions';

/**
 * Declares the permissions required to access an HTTP route.
 */
export const RequirePermissions = (...permissions: Permission[]): MethodDecorator =>
  SetMetadata(PERMISSIONS_KEY, permissions);
