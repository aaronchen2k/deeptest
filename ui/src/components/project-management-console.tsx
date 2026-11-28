'use client';
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FolderOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {
  deleteProject,
  describeApiError,
  listProjectMembers,
  listProjects,
  type ProjectMemberRole,
  type ProjectStatus,
  type ProjectView,
} from '@/lib/api';
import {useAuthStore} from '@/lib/auth-store';
import {
  canManageProject,
  formatDateTime,
  formatRelativeTime,
  initials,
  projectStatusLabel,
} from '@/lib/projects';
import {cn} from '@/lib/utils';
import {ProjectFormDialog} from './project-form-dialog';
import {ProjectMembersDialog} from './project-members-dialog';
import {Skeleton} from './skeleton';
import {Button} from './ui/button';
import {ConfirmDialog} from './ui/confirm-dialog';
import {useToast} from './ui/toast';

const PAGE_SIZE = 10;
const PROJECTS_CHANGED_EVENT = 'deeptest:projects-changed';
const INPUT_CLASS =
  'h-8 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--muted-foreground)] focus:border-[var(--ring)] focus:ring-1 focus:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50';

function TableSkeleton(): React.JSX.Element {
  return (
    <>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <tr key={index} className="border-b border-[var(--border)] last:border-b-0">
          <td className="p-2.5">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="mt-2 h-2.5 w-48" />
          </td>
          <td className="p-2.5"><Skeleton className="h-5 w-14 rounded-full" /></td>
          <td className="p-2.5"><Skeleton className="h-3 w-24" /></td>
          <td className="p-2.5"><Skeleton className="h-3 w-8" /></td>
          <td className="p-2.5"><Skeleton className="h-3 w-20" /></td>
          <td className="p-2.5"><Skeleton className="ml-auto h-7 w-24" /></td>
        </tr>
      ))}
    </>
  );
}

export function ProjectManagementConsole(): React.JSX.Element {
  const toast = useToast();
  const user = useAuthStore((state) => state.user);

  const [rows, setRows] = useState<ProjectView[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | ProjectStatus>('all');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [membershipRoles, setMembershipRoles] = useState<Record<number, ProjectMemberRole>>({});

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectView | null>(null);
  const [membersTarget, setMembersTarget] = useState<ProjectView | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectView | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRows(null);
    void listProjects({
      page,
      pageSize: PAGE_SIZE,
      keyword: search || undefined,
      status: status === 'all' ? undefined : status,
    })
      .then((result) => {
        if (cancelled) return;
        setRows(result.items);
        setTotal(result.total);
      })
      .catch((caught) => {
        if (cancelled) return;
        setError(describeApiError(caught).message);
        setRows([]);
        setTotal(0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, reloadKey, search, status]);

  useEffect(() => {
    if (!rows || !user || user.role === 'admin') return;
    const projectsWithoutOwnerRole = rows.filter((project) => project.ownerId !== user.id);
    if (projectsWithoutOwnerRole.length === 0) {
      setMembershipRoles({});
      return;
    }

    let cancelled = false;
    void Promise.all(
      projectsWithoutOwnerRole.map(async (project) => {
        try {
          const members = await listProjectMembers(project.id);
          return [project.id, members.find((member) => member.userId === user.id)?.role] as const;
        } catch {
          return [project.id, undefined] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<number, ProjectMemberRole> = {};
      for (const [projectId, role] of entries) {
        if (role) next[projectId] = role;
      }
      setMembershipRoles(next);
    });

    return () => {
      cancelled = true;
    };
  }, [rows, user]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  const refresh = (): void => {
    setReloadKey((value) => value + 1);
  };

  const openCreate = (): void => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (project: ProjectView): void => {
    setEditing(project);
    setFormOpen(true);
  };

  const handleSaved = (saved: ProjectView, mode: 'create' | 'edit'): void => {
    setFormOpen(false);
    setEditing(null);
    toast.success(mode === 'create' ? `项目「${saved.name}」已创建。` : `项目「${saved.name}」已更新。`);
    if (mode === 'create') setPage(1);
    setReloadKey((value) => value + 1);
    window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));
  };

  const removeProject = async (): Promise<void> => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteProject(deleteTarget.id);
      const removedName = deleteTarget.name;
      setDeleteTarget(null);
      toast.success(`项目「${removedName}」已删除。`);
      if (rows?.length === 1 && page > 1) setPage(page - 1);
      setReloadKey((value) => value + 1);
      window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));
    } catch (caught) {
      setDeleteError(describeApiError(caught).message);
    } finally {
      setDeleting(false);
    }
  };

  const hasFilters = Boolean(search || status !== 'all');

  return (
    <section className="w-full max-w-full min-w-0">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold">项目管理</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--muted-foreground)]">
            创建和维护项目，管理项目成员及其角色权限。
          </p>
        </div>
      </header>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative block min-w-0 flex-1 sm:max-w-sm">
          <span className="sr-only">搜索项目</span>
          <Search
            aria-hidden
            size={15}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--muted-foreground)]"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="搜索项目名称、编码或描述"
            className={`${INPUT_CLASS} w-full pr-8 pl-8`}
          />
          {searchInput && (
            <button
              type="button"
              aria-label="清除搜索"
              className="absolute top-1/2 right-1.5 grid size-5 -translate-y-1/2 place-items-center rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
              onClick={() => setSearchInput('')}
            >
              <X aria-hidden size={13} />
            </button>
          )}
        </label>
        <label className="block min-w-0 sm:w-36 sm:flex-none">
          <span className="sr-only">按状态筛选</span>
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as 'all' | ProjectStatus);
              setPage(1);
            }}
            className={`${INPUT_CLASS} w-full text-left`}
          >
            <option value="all">全部状态</option>
            <option value="active">活跃</option>
            <option value="archived">已归档</option>
          </select>
        </label>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[var(--primary)] px-3 text-[13px] text-[var(--primary-foreground)] hover:opacity-90 sm:ml-auto"
        >
          <Plus aria-hidden size={15} />
          新建项目
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-red-500/25 bg-red-500/[0.06] px-3 py-2 text-xs text-red-700 dark:text-red-300"
        >
          <CircleAlert aria-hidden size={15} className="shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="ghost" size="sm" className="h-7 px-2" onClick={refresh}>
            重新加载
          </Button>
        </div>
      )}

      <div className="mt-4 overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--card)]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] table-fixed border-collapse text-sm">
            <thead>
              <tr className="bg-[var(--muted)] text-left text-xs text-[var(--muted-foreground)]">
                <th className="w-[30%] border-b border-[var(--border)] p-2.5 font-medium">项目</th>
                <th className="w-[11%] border-b border-[var(--border)] p-2.5 font-medium">状态</th>
                <th className="w-[20%] border-b border-[var(--border)] p-2.5 font-medium">负责人</th>
                <th className="w-[9%] border-b border-[var(--border)] p-2.5 font-medium">成员</th>
                <th className="w-[18%] border-b border-[var(--border)] p-2.5 font-medium">最近更新</th>
                <th className="w-[12%] border-b border-[var(--border)] p-2.5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows === null ? (
                <TableSkeleton />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center">
                    <FolderOpen className="mx-auto size-8 text-[var(--muted-foreground)]" aria-hidden />
                    <p className="mt-3 text-sm font-semibold">
                      {hasFilters ? '没有匹配的项目' : '还没有项目'}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">
                      {hasFilters
                        ? '调整搜索词或状态筛选后再试。'
                        : '创建第一个项目，开始组织团队与协作。'}
                    </p>
                    {hasFilters ? (
                      <Button
                        className="mt-4"
                        variant="outline"
                        onClick={() => {
                          setSearchInput('');
                          setSearch('');
                          setStatus('all');
                          setPage(1);
                        }}
                      >
                        清除筛选
                      </Button>
                    ) : (
                      <Button className="mt-4" variant="default" onClick={openCreate}>
                        <Plus className="size-4" aria-hidden />
                        新建项目
                      </Button>
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((project) => {
                  const canManage = canManageProject(user, project, membershipRoles[project.id]);
                  return (
                    <tr
                      key={project.id}
                      className="group border-b border-[var(--border)] last:border-b-0"
                    >
                      <td className="min-w-0 p-2.5 align-middle">
                        <button
                          type="button"
                          className="block min-w-0 max-w-full text-left"
                          onClick={() => {
                            if (canManage) openEdit(project);
                            else setMembersTarget(project);
                          }}
                        >
                          <span className="block truncate font-medium group-hover:text-[var(--primary)]">
                            {project.name}
                          </span>
                          <span className="block truncate text-xs text-[var(--muted-foreground)]">
                            {project.code}
                            {project.description ? ` · ${project.description}` : ''}
                          </span>
                        </button>
                      </td>
                      <td className="p-2.5 align-middle">
                        <span
                          className={cn(
                            'inline-flex rounded-full px-2 py-0.5 text-[11px] leading-4',
                            project.status === 'active'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]'
                              : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
                          )}
                        >
                          {projectStatusLabel(project.status)}
                        </span>
                      </td>
                      <td className="p-2.5 align-middle">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--muted)] text-[9px] font-semibold text-[var(--muted-foreground)]">
                            {initials(project.owner.displayName)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium">{project.owner.displayName}</p>
                            <p className="truncate text-[10px] text-[var(--muted-foreground)]">
                              @{project.owner.username}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="p-2.5 align-middle">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-md px-1 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                          title="查看项目成员"
                          onClick={() => setMembersTarget(project)}
                        >
                          <Users size={13} aria-hidden />
                          <span className="tabular-nums">{project.memberCount}</span>
                        </button>
                      </td>
                      <td className="p-2.5 align-middle text-xs text-[var(--muted-foreground)]">
                        <span title={formatDateTime(project.updatedAt)}>
                          {formatRelativeTime(project.updatedAt)}
                        </span>
                      </td>
                      <td className="p-2.5 align-middle">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setMembersTarget(project)}
                            aria-label={`查看 ${project.name} 的项目成员`}
                            title="项目成员"
                            className="inline-flex size-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                          >
                            <Users aria-hidden size={15} />
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(project)}
                                aria-label={`编辑 ${project.name}`}
                                title="编辑项目"
                                className="inline-flex size-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                              >
                                <Pencil aria-hidden size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(project);
                                }}
                                aria-label={`删除 ${project.name}`}
                                title="删除项目"
                                className="inline-flex size-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-red-500/10 hover:text-red-500"
                              >
                                <Trash2 aria-hidden size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <footer className="flex min-h-14 flex-col items-start justify-between gap-3 border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted-foreground)] md:flex-row md:items-center">
          <span>
            共 <span className="font-medium tabular-nums text-[var(--foreground)]">{total}</span> 个项目，第 {page} / {pageCount} 页，每页 {PAGE_SIZE} 条
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 text-[13px] text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-45"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              <ChevronLeft aria-hidden size={16} />
              上一页
            </button>
            <button
              type="button"
              disabled={page >= pageCount || loading}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 text-[13px] text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-45"
              onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
            >
              下一页
              <ChevronRight aria-hidden size={16} />
            </button>
          </div>
        </footer>
      </div>

      <ProjectFormDialog
        open={formOpen}
        project={editing}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        onSaved={handleSaved}
      />

      <ProjectMembersDialog
        open={membersTarget !== null}
        project={membersTarget}
        currentUser={user}
        onOpenChange={(open) => {
          if (!open) setMembersTarget(null);
        }}
        onChanged={refresh}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        title="删除项目"
        description={
          <span>
            确定删除项目「{deleteTarget?.name ?? ''}」吗？项目会从列表中移除，成员关系也会一并解除。
            {deleteError && <span className="mt-2 block text-red-600 dark:text-red-400">{deleteError}</span>}
          </span>
        }
        confirmLabel={deleting ? '正在删除…' : '删除项目'}
        cancelLabel="取消"
        destructive
        disabled={deleting}
        onConfirm={() => void removeProject()}
      />
    </section>
  );
}
