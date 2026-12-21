import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '../auth.config';

export const ROLES_KEY = 'cropbridge:roles';

/** Restrict a controller/route to one or more CropBridge roles. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
