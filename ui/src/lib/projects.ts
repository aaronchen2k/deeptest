import type {ProjectMemberRole, ProjectStatus, UserView} from './api.ts';

export type ProjectDraft = {
  code: string;
  name: string;
  description: string;
  status: ProjectStatus;
};

export type ProjectDraftErrors = Partial<Record<keyof ProjectDraft, string>>;

export const EMPTY_PROJECT_DRAFT: ProjectDraft = {
  code: '',
  name: '',
  description: '',
  status: 'active',
};

const CODE_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

export function normalizeProjectDraft(draft: ProjectDraft): ProjectDraft {
  return {
    ...draft,
    code: draft.code.trim().toLowerCase(),
    name: draft.name.trim(),
    description: draft.description.trim(),
  };
}

export function validateProjectDraft(draft: ProjectDraft): ProjectDraftErrors {
  const errors: ProjectDraftErrors = {};
  if (!draft.code) {
    errors.code = '请输入项目编码。';
  } else if (draft.code.length < 2 || draft.code.length > 50) {
    errors.code = '项目编码需要 2 到 50 个字符。';
  } else if (!CODE_PATTERN.test(draft.code)) {
    errors.code = '仅支持小写字母、数字、下划线和短横线，且必须以字母或数字开头。';
  }

  if (!draft.name) {
    errors.name = '请输入项目名称。';
  } else if (draft.name.length < 2 || draft.name.length > 120) {
    errors.name = '项目名称需要 2 到 120 个字符。';
  }

  if (draft.description.length > 2000) {
    errors.description = '项目描述不能超过 2000 个字符。';
  }

  return errors;
}

export function hasProjectDraftErrors(errors: ProjectDraftErrors): boolean {
  return Object.keys(errors).length > 0;
}

export function projectStatusLabel(status: ProjectStatus): string {
  return status === 'active' ? '活跃' : '已归档';
}

export function memberRoleLabel(role: ProjectMemberRole): string {
  if (role === 'owner') return '负责人';
  if (role === 'admin') return '项目管理员';
  return '成员';
}

export function userRoleLabel(user: Pick<UserView, 'role'>): string {
  return user.role === 'admin' ? '平台管理员' : '普通成员';
}

export function initials(value: string): string {
  const normalized = value.trim();
  if (!normalized) return '?';
  const parts = normalized.split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  return Array.from(normalized).slice(0, 2).join('').toUpperCase();
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatRelativeTime(value: string | null | undefined, now = Date.now()): string {
  if (!value) return '—';
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return value;
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 60) return '刚刚';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} 天前`;
  return formatDateTime(value);
}

export function canManageProject(
  user: UserView | null,
  project: {ownerId: number},
  membershipRole?: ProjectMemberRole
): boolean {
  if (!user) return false;
  return user.role === 'admin' || project.ownerId === user.id || membershipRole === 'admin';
}
