import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { DataSource, Repository } from 'typeorm';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import { Project } from '../projects/project.entity';
import { ProjectMember } from '../projects/project-member.entity';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { CreateUserDto } from './dto/create-user.dto';
import type { QueryUsersDto } from './dto/query-users.dto';
import type { UpdateUserDto } from './dto/update-user.dto';
import { User } from './user.entity';
import { toUserView, type UserView } from './user.view';

export type UserPage = {
  items: UserView[];
  total: number;
  page: number;
  pageSize: number;
};

export type BootstrapAdminInput = {
  username: string;
  email: string;
  password: string;
  displayName: string;
};

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @InjectRepository(ProjectMember) private readonly members: Repository<ProjectMember>,
    private readonly dataSource: DataSource,
  ) {}

  async list(query: QueryUsersDto): Promise<UserPage> {
    const builder = this.users.createQueryBuilder('user');
    const keyword = query.keyword?.trim().toLowerCase();
    if (keyword) {
      builder.andWhere(
        '(LOWER(user.username) LIKE :keyword OR LOWER(user.email) LIKE :keyword OR LOWER(user.displayName) LIKE :keyword)',
        { keyword: `%${keyword}%` },
      );
    }
    if (query.role) builder.andWhere('user.role = :role', { role: query.role });
    if (query.status) builder.andWhere('user.status = :status', { status: query.status });

    const [items, total] = await builder
      .orderBy('user.createdAt', 'DESC')
      .addOrderBy('user.id', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();

    return { items: items.map(toUserView), total, page: query.page, pageSize: query.pageSize };
  }

  async get(id: number): Promise<UserView> {
    return toUserView(await this.requireById(id));
  }

  async create(input: CreateUserDto): Promise<UserView> {
    const username = input.username.trim().toLowerCase();
    const email = input.email.trim().toLowerCase();
    await this.assertUnique(username, email);
    const user = this.users.create({
      username,
      email,
      displayName: input.displayName?.trim() || username,
      passwordHash: await bcrypt.hash(input.password, 12),
      role: input.role ?? 'member',
      status: 'active',
      lastLoginAt: null,
    });
    return toUserView(await this.users.save(user));
  }

  async update(id: number, input: UpdateUserDto): Promise<UserView> {
    const user = await this.requireById(id);
    const username = input.username?.trim().toLowerCase();
    const email = input.email?.trim().toLowerCase();
    await this.assertUnique(username, email, id);

    if ((input.role && input.role !== 'admin') || input.status === 'disabled') {
      await this.assertNotLastActiveAdmin(user);
    }

    if (username) user.username = username;
    if (email) user.email = email;
    if (input.displayName !== undefined) user.displayName = input.displayName.trim() || user.username;
    if (input.role) user.role = input.role;
    if (input.status) user.status = input.status;
    return toUserView(await this.users.save(user));
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    if (id === actor.id) throw new ConflictException('不能删除当前登录用户');
    const user = await this.requireById(id);
    await this.assertNotLastActiveAdmin(user);

    const ownedProjectCount = await this.projects.count({ where: { ownerId: id } });
    if (ownedProjectCount > 0) {
      throw new ConflictException('该用户仍拥有项目，请先转移或删除项目');
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(ProjectMember).delete({ userId: id });
      await manager.getRepository(User).softDelete({ id });
    });
  }

  async changePassword(
    actor: AuthenticatedUser,
    targetId: number,
    input: ChangePasswordDto,
  ): Promise<void> {
    const isSelf = actor.id === targetId;
    if (!isSelf && actor.role !== 'admin') {
      throw new ForbiddenException('只能修改自己的密码');
    }

    const target = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :targetId', { targetId })
      .getOne();
    if (!target) throw new NotFoundException('用户不存在');

    if (isSelf) {
      if (!input.currentPassword || !(await bcrypt.compare(input.currentPassword, target.passwordHash))) {
        throw new UnauthorizedException('当前密码错误');
      }
    }

    target.passwordHash = await bcrypt.hash(input.newPassword, 12);
    await this.users.save(target);
  }

  async authenticate(identifier: string, password: string): Promise<User> {
    const normalized = identifier.trim().toLowerCase();
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.username = :identifier OR user.email = :identifier', { identifier: normalized })
      .getOne();

    if (!user || user.status !== 'active' || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('账号或密码错误');
    }

    user.lastLoginAt = new Date();
    await this.users.update({ id: user.id }, { lastLoginAt: user.lastLoginAt });
    return user;
  }

  async findActiveById(id: number): Promise<User | null> {
    return this.users.findOne({ where: { id, status: 'active' } });
  }

  async ensureBootstrapAdmin(input: BootstrapAdminInput | null): Promise<void> {
    if ((await this.users.count()) > 0) return;
    if (!input) {
      this.logger.warn('No users exist. Set PLATFORM_BOOTSTRAP_ADMIN_* to create the first administrator.');
      return;
    }
    await this.create({ ...input, role: 'admin' });
    this.logger.log(`Bootstrap administrator "${input.username}" created`);
  }

  private async requireById(id: number): Promise<User> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('用户不存在');
    return user;
  }

  private async assertUnique(username: string | undefined, email: string | undefined, exceptId?: number): Promise<void> {
    if (!username && !email) return;
    const builder = this.users.createQueryBuilder('user');
    if (username && email) {
      builder.andWhere('(user.username = :username OR user.email = :email)', { username, email });
    } else if (username) {
      builder.andWhere('user.username = :username', { username });
    } else {
      builder.andWhere('user.email = :email', { email });
    }
    if (exceptId) builder.andWhere('user.id != :exceptId', { exceptId });
    const existing = await builder.getOne();
    if (!existing) return;
    if (username && existing.username === username) throw new ConflictException('用户名已存在');
    throw new ConflictException('邮箱已存在');
  }

  private async assertNotLastActiveAdmin(user: User): Promise<void> {
    if (user.role !== 'admin' || user.status !== 'active') return;
    const activeAdminCount = await this.users.count({ where: { role: 'admin', status: 'active' } });
    if (activeAdminCount <= 1) throw new ConflictException('不能停用或降级最后一个管理员');
  }
}
