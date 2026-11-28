import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { jwtExpiresIn } from '../config/environment';
import { toUserView, type UserView } from '../users/user.view';
import { UsersService } from '../users/users.service';
import type { JwtPayload } from './authenticated-user';

export type LoginResult = {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
  user: UserView;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
  ) {}

  async login(identifier: string, password: string): Promise<LoginResult> {
    const user = await this.users.authenticate(identifier, password);
    const payload: JwtPayload = { sub: user.id, username: user.username, role: user.role };
    return {
      accessToken: await this.jwt.signAsync(payload),
      tokenType: 'Bearer',
      expiresIn: jwtExpiresIn,
      user: toUserView(user),
    };
  }

  getProfile(userId: number): Promise<UserView> {
    return this.users.get(userId);
  }
}
