import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import type { AddProjectMemberDto } from './dto/add-project-member.dto';
import type { UpdateProjectMemberDto } from './dto/update-project-member.dto';
import { ProjectMember } from './project-member.entity';
import { toProjectMemberView, type ProjectMemberView } from './project.view';
import { ProjectsService } from './projects.service';
import { User } from '../users/user.entity';

const ROLE_WEIGHT: Record<ProjectMemberView['role'], number> = { owner: 0, admin: 1, member: 2 };

@Injectable()
export class ProjectMembersService {
  constructor(
    @InjectRepository(ProjectMember) private readonly members: Repository<ProjectMember>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly projects: ProjectsService,
  ) {}

  async list(projectId: number, actor: AuthenticatedUser): Promise<ProjectMemberView[]> {
    await this.projects.getForActor(projectId, actor);
    const members = await this.members.find({
      where: { projectId },
      relations: { user: true },
      order: { createdAt: 'ASC' },
    });
    return members.sort((a, b) => ROLE_WEIGHT[a.role] - ROLE_WEIGHT[b.role]).map(toProjectMemberView);
  }

  async add(projectId: number, actor: AuthenticatedUser, input: AddProjectMemberDto): Promise<ProjectMemberView> {
    await this.projects.getForActor(projectId, actor, 'manage');
    const user = await this.users.findOne({ where: { id: input.userId } });
    if (!user) throw new NotFoundException('用户不存在');
    if (user.status !== 'active') throw new ConflictException('不能添加已停用的用户');

    const existing = await this.members.findOne({ where: { projectId, userId: input.userId } });
    if (existing) throw new ConflictException('该用户已是项目成员');

    const member = await this.members.save(
      this.members.create({ projectId, userId: input.userId, role: input.role ?? 'member' }),
    );
    return this.getById(member.id);
  }

  async update(
    projectId: number,
    userId: number,
    actor: AuthenticatedUser,
    input: UpdateProjectMemberDto,
  ): Promise<ProjectMemberView> {
    await this.projects.getForActor(projectId, actor, 'manage');
    const member = await this.requireMember(projectId, userId);
    if (member.role === 'owner') throw new ConflictException('不能修改项目负责人的成员角色');
    member.role = input.role;
    await this.members.save(member);
    return this.getById(member.id);
  }

  async remove(projectId: number, userId: number, actor: AuthenticatedUser): Promise<void> {
    await this.projects.getForActor(projectId, actor, 'manage');
    const member = await this.requireMember(projectId, userId);
    if (member.role === 'owner') throw new ConflictException('不能移除项目负责人');
    await this.members.delete({ id: member.id });
  }

  private async getById(id: number): Promise<ProjectMemberView> {
    const member = await this.members.findOne({ where: { id }, relations: { user: true } });
    if (!member) throw new NotFoundException('项目成员不存在');
    return toProjectMemberView(member);
  }

  private async requireMember(projectId: number, userId: number): Promise<ProjectMember> {
    const member = await this.members.findOne({ where: { projectId, userId } });
    if (!member) throw new NotFoundException('项目成员不存在');
    return member;
  }
}
