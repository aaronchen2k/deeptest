import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { AuthenticatedUser } from '../auth/authenticated-user';
import type { CreateProjectDto } from './dto/create-project.dto';
import type { QueryProjectsDto } from './dto/query-projects.dto';
import type { UpdateProjectDto } from './dto/update-project.dto';
import { ProjectMember } from './project-member.entity';
import { Project } from './project.entity';
import { toProjectView, type ProjectView } from './project.view';

export type ProjectPage = {
  items: ProjectView[];
  total: number;
  page: number;
  pageSize: number;
};

export type ProjectPermission = 'read' | 'manage';

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @InjectRepository(ProjectMember) private readonly members: Repository<ProjectMember>,
    private readonly dataSource: DataSource,
  ) {}

  async list(actor: AuthenticatedUser, query: QueryProjectsDto): Promise<ProjectPage> {
    const builder = this.projects
      .createQueryBuilder('project')
      .leftJoinAndSelect('project.owner', 'owner')
      .loadRelationCountAndMap('project.memberCount', 'project.members');

    if (actor.role !== 'admin') {
      builder
        .leftJoin('project.members', 'actorMembership', 'actorMembership.userId = :actorId', { actorId: actor.id })
        .andWhere('(project.ownerId = :actorId OR actorMembership.userId = :actorId)', { actorId: actor.id });
    }

    const keyword = query.keyword?.trim().toLowerCase();
    if (keyword) {
      builder.andWhere(
        '(LOWER(project.code) LIKE :keyword OR LOWER(project.name) LIKE :keyword OR LOWER(project.description) LIKE :keyword)',
        { keyword: `%${keyword}%` },
      );
    }
    if (query.status) builder.andWhere('project.status = :status', { status: query.status });

    const [items, total] = await builder
      .orderBy('project.createdAt', 'DESC')
      .addOrderBy('project.id', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();

    return items.length === 0
      ? { items: [], total, page: query.page, pageSize: query.pageSize }
      : {
          items: items.map((project) => toProjectView(project)),
          total,
          page: query.page,
          pageSize: query.pageSize,
        };
  }

  async getForActor(id: number, actor: AuthenticatedUser, permission: ProjectPermission = 'read'): Promise<ProjectView> {
    const project = await this.requireById(id);
    await this.assertPermission(project, actor, permission);
    const memberCount = await this.members.count({ where: { projectId: id } });
    return toProjectView(project, memberCount);
  }

  async create(actor: AuthenticatedUser, input: CreateProjectDto): Promise<ProjectView> {
    const code = input.code.trim().toLowerCase();
    await this.assertUniqueCode(code);

    const projectId = await this.dataSource.transaction(async (manager) => {
      const projects = manager.getRepository(Project);
      const members = manager.getRepository(ProjectMember);
      const project = await projects.save(
        projects.create({
          code,
          name: input.name.trim(),
          description: input.description?.trim() || null,
          status: input.status ?? 'active',
          ownerId: actor.id,
        }),
      );
      await members.save(
        members.create({ projectId: project.id, userId: actor.id, role: 'owner' }),
      );
      return project.id;
    });

    return this.getForActor(projectId, actor);
  }

  async update(id: number, actor: AuthenticatedUser, input: UpdateProjectDto): Promise<ProjectView> {
    const project = await this.requireById(id);
    await this.assertPermission(project, actor, 'manage');

    if (input.code) {
      const code = input.code.trim().toLowerCase();
      await this.assertUniqueCode(code, id);
      project.code = code;
    }
    if (input.name !== undefined) project.name = input.name.trim();
    if (input.description !== undefined) project.description = input.description.trim() || null;
    if (input.status) project.status = input.status;
    await this.projects.save(project);
    return this.getForActor(id, actor);
  }

  async remove(id: number, actor: AuthenticatedUser): Promise<void> {
    const project = await this.requireById(id);
    await this.assertPermission(project, actor, 'manage');
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(ProjectMember).delete({ projectId: id });
      await manager.getRepository(Project).softDelete({ id });
    });
  }

  async assertPermission(project: Project, actor: AuthenticatedUser, permission: ProjectPermission): Promise<void> {
    if (actor.role === 'admin' || project.ownerId === actor.id) return;

    const membership = await this.members.findOne({ where: { projectId: project.id, userId: actor.id } });
    if (!membership) throw new NotFoundException('项目不存在或无权访问');
    if (permission === 'manage' && membership.role !== 'admin') {
      throw new ForbiddenException('只有项目负责人或项目管理员可以执行该操作');
    }
  }

  private async requireById(id: number): Promise<Project> {
    const project = await this.projects.findOne({ where: { id }, relations: { owner: true } });
    if (!project) throw new NotFoundException('项目不存在');
    return project;
  }

  private async assertUniqueCode(code: string, exceptId?: number): Promise<void> {
    const existing = await this.projects.findOne({ where: { code } });
    if (existing && existing.id !== exceptId) throw new ConflictException('项目编码已存在');
  }
}
