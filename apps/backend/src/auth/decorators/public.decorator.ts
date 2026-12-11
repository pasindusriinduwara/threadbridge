import { SetMetadata } from '@nestjs/common';

/**
 * Metadata key used to identify public HTTP routes.
 */
export const IS_PUBLIC_KEY = 'threadbridge:is-public';

/**
 * Explicitly allows a route to bypass authentication.
 */
export const Public = (): MethodDecorator => SetMetadata(IS_PUBLIC_KEY, true);
