import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '../users/user.entity';

export const ROLES_KEY = 'platform:roles';
export const Roles = (...roles: UserRole[]): MethodDecorator & ClassDecorator => SetMetadata(ROLES_KEY, roles);
