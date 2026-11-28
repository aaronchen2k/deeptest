import {readAuthToken} from './token-storage.ts';

export type UserRole = 'admin' | 'member';
export type UserStatus = 'active' | 'disabled';
export type ProjectStatus = 'active' | 'archived';
export type ProjectMemberRole = 'owner' | 'admin' | 'member';

export type UserView = {
  id: number;
  username: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LoginResult = {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
  user: UserView;
};

export type ProjectView = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  ownerId: number;
  owner: UserView;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ProjectMemberView = {
  id: number;
  projectId: number;
  userId: number;
  role: ProjectMemberRole;
  user: UserView;
  createdAt: string;
  updatedAt: string;
};

export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export type ProjectPageQuery = {
  page?: number;
  pageSize?: number;
  keyword?: string;
  status?: ProjectStatus;
};

export type UserPageQuery = {
  page?: number;
  pageSize?: number;
  keyword?: string;
  role?: UserRole;
  status?: UserStatus;
};

export type ProjectInput = {
  code: string;
  name: string;
  description?: string;
  status?: ProjectStatus;
};

export type ProjectUpdateInput = Partial<ProjectInput>;

export type AddProjectMemberInput = {
  userId: number;
  role?: Exclude<ProjectMemberRole, 'owner'>;
};

const API_BASE = (process.env.NEXT_PUBLIC_PLATFORM_API_BASE?.trim() || '/api').replace(/\/+$/, '');

const ERROR_MESSAGES: Record<string, string> = {
  unauthorized: '登录已失效，请重新登录。',
  forbidden: '当前账号没有权限执行此操作。',
  not_found: '请求的资源不存在或已无权访问。',
  internal_error: '服务端处理失败，请稍后重试。',
  'network.unreachable': '无法连接到平台服务，请确认服务已启动。',
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly referenceMessage: string;

  constructor(status: number, code: string, referenceMessage: string) {
    const display =
      code === 'conflict' || code === 'invalid_request'
        ? referenceMessage
        : ERROR_MESSAGES[code] || referenceMessage;
    super(display || '请求失败');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.referenceMessage = referenceMessage;
  }
}

export type ApiErrorShape = {
  status: number;
  code: string;
  message: string;
};

export function describeApiError(error: unknown): ApiErrorShape {
  if (error instanceof ApiError) {
    return {status: error.status, code: error.code, message: error.message};
  }
  if (error instanceof Error) {
    return {status: 0, code: 'network.unreachable', message: error.message};
  }
  return {status: 0, code: 'network.unreachable', message: ERROR_MESSAGES['network.unreachable']};
}

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    search.set(name, String(value));
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : '';
}

async function readError(response: Response): Promise<ApiError> {
  let code = `http.${response.status}`;
  let message = `请求失败（HTTP ${response.status}）`;
  try {
    const body = (await response.json()) as {code?: unknown; message?: unknown};
    if (typeof body.code === 'string' && body.code) code = body.code;
    if (typeof body.message === 'string' && body.message) message = body.message;
  } catch {
    // A non-JSON error body keeps the HTTP-derived reference message.
  }
  return new ApiError(response.status, code, message);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = readAuthToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {...init, headers});
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ApiError(0, 'network.unreachable', `无法连接到平台服务：${detail}`);
  }

  if (!response.ok) {
    const error = await readError(response);
    if (response.status === 401 && token && path !== '/auth/login' && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('deeptest:unauthorized'));
    }
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function login(identifier: string, password: string): Promise<LoginResult> {
  return request<LoginResult>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({identifier, password}),
  });
}

export function getCurrentUser(): Promise<UserView> {
  return request<UserView>('/auth/me');
}

export function listProjects(query: ProjectPageQuery = {}): Promise<Page<ProjectView>> {
  return request<Page<ProjectView>>(
    `/projects${queryString({
      page: query.page,
      pageSize: query.pageSize,
      keyword: query.keyword,
      status: query.status,
    })}`
  );
}

export function getProject(projectId: number): Promise<ProjectView> {
  return request<ProjectView>(`/projects/${projectId}`);
}

export function createProject(input: ProjectInput): Promise<ProjectView> {
  return request<ProjectView>('/projects', {method: 'POST', body: JSON.stringify(input)});
}

export function updateProject(projectId: number, input: ProjectUpdateInput): Promise<ProjectView> {
  return request<ProjectView>(`/projects/${projectId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteProject(projectId: number): Promise<void> {
  return request<void>(`/projects/${projectId}`, {method: 'DELETE'});
}

export function listProjectMembers(projectId: number): Promise<ProjectMemberView[]> {
  return request<ProjectMemberView[]>(`/projects/${projectId}/members`);
}

export function addProjectMember(
  projectId: number,
  input: AddProjectMemberInput
): Promise<ProjectMemberView> {
  return request<ProjectMemberView>(`/projects/${projectId}/members`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateProjectMember(
  projectId: number,
  userId: number,
  role: Exclude<ProjectMemberRole, 'owner'>
): Promise<ProjectMemberView> {
  return request<ProjectMemberView>(`/projects/${projectId}/members/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({role}),
  });
}

export function removeProjectMember(projectId: number, userId: number): Promise<void> {
  return request<void>(`/projects/${projectId}/members/${userId}`, {method: 'DELETE'});
}

export function listUsers(query: UserPageQuery = {}): Promise<Page<UserView>> {
  return request<Page<UserView>>(
    `/users${queryString({
      page: query.page,
      pageSize: query.pageSize,
      keyword: query.keyword,
      role: query.role,
      status: query.status,
    })}`
  );
}
