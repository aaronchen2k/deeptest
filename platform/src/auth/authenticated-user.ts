import type { UserRole, UserStatus } from '../users/user.entity';

export type AuthenticatedUser = {
  id: number;
  username: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
};

export type JwtPayload = {
  sub: number;
  username: string;
  role: UserRole;
};
