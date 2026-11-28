import type { ProjectMember, ProjectMemberRole } from './project-member.entity';
import type { Project } from './project.entity';
import { toUserView, type UserView } from '../users/user.view';

export type ProjectView = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  status: Project['status'];
  ownerId: number;
  owner: UserView;
  memberCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type ProjectMemberView = {
  id: number;
  projectId: number;
  userId: number;
  role: ProjectMemberRole;
  user: UserView;
  createdAt: Date;
  updatedAt: Date;
};

export function toProjectView(project: Project, memberCount?: number): ProjectView {
  return {
    id: project.id,
    code: project.code,
    name: project.name,
    description: project.description,
    status: project.status,
    ownerId: project.ownerId,
    owner: toUserView(project.owner),
    memberCount: memberCount ?? (project as Project & { memberCount?: number }).memberCount ?? 0,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

export function toProjectMemberView(member: ProjectMember): ProjectMemberView {
  return {
    id: member.id,
    projectId: member.projectId,
    userId: member.userId,
    role: member.role,
    user: toUserView(member.user),
    createdAt: member.createdAt,
    updatedAt: member.updatedAt,
  };
}
