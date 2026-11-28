'use client';
import {
  Crown,
  LoaderCircle,
  Search,
  Trash2,
  UserPlus,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {
  addProjectMember,
  describeApiError,
  listProjectMembers,
  listUsers,
  removeProjectMember,
  updateProjectMember,
  type ProjectMemberRole,
  type ProjectMemberView,
  type ProjectView,
  type UserView,
} from '@/lib/api';
import {formatRelativeTime, initials, memberRoleLabel} from '@/lib/projects';
import {cn} from '@/lib/utils';
import {ConfirmDialog} from './ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/dialog';
import {Badge, ErrorText} from './ui/primitives';
import {useToast} from './ui/toast';
import {Button} from './ui/button';
import {Skeleton} from './skeleton';

const INPUT_CLASS =
  'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition-shadow placeholder:text-muted-foreground/65 focus:border-[var(--primary-border)] focus:ring-2 focus:ring-[var(--primary-ring)] disabled:cursor-not-allowed disabled:opacity-60';

function MemberAvatar({name}: {name: string}): React.JSX.Element {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--primary-soft)] text-[11px] font-semibold text-[var(--primary-soft-foreground)]">
      {initials(name)}
    </span>
  );
}

export function ProjectMembersDialog({
  open,
  project,
  currentUser,
  onOpenChange,
  onChanged,
}: {
  open: boolean;
  project: ProjectView | null;
  currentUser: UserView | null;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
}): React.JSX.Element {
  const toast = useToast();
  const [members, setMembers] = useState<ProjectMemberView[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [roleBusy, setRoleBusy] = useState<number | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ProjectMemberView | null>(null);
  const [removing, setRemoving] = useState(false);

  const [userIdInput, setUserIdInput] = useState('');
  const [addRole, setAddRole] = useState<Exclude<ProjectMemberRole, 'owner'>>('member');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [userQuery, setUserQuery] = useState('');
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [userResults, setUserResults] = useState<UserView[] | null>(null);
  const [userSearchError, setUserSearchError] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<UserView | null>(null);

  useEffect(() => {
    if (!open || !project) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setMembers(null);
    void listProjectMembers(project.id)
      .then((items) => {
        if (!cancelled) setMembers(items);
      })
      .catch((caught) => {
        if (!cancelled) setError(describeApiError(caught).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, project?.id, reloadKey]);

  useEffect(() => {
    if (!open) return;
    setUserIdInput('');
    setAddRole('member');
    setAddError(null);
    setUserQuery('');
    setUserResults(null);
    setUserSearchError(null);
    setSelectedUser(null);
    setRemoveTarget(null);
  }, [open, project?.id]);

  const membership = members?.find((member) => member.userId === currentUser?.id);
  const canManage =
    currentUser?.role === 'admin' ||
    membership?.role === 'owner' ||
    membership?.role === 'admin';

  const searchUsers = async (): Promise<void> => {
    const keyword = userQuery.trim();
    if (!keyword || searchingUsers) return;
    setSearchingUsers(true);
    setUserSearchError(null);
    try {
      const result = await listUsers({keyword, page: 1, pageSize: 10, status: 'active'});
      setUserResults(result.items);
    } catch (caught) {
      setUserResults(null);
      setUserSearchError(describeApiError(caught).message);
    } finally {
      setSearchingUsers(false);
    }
  };

  const chooseUser = (user: UserView): void => {
    setSelectedUser(user);
    setUserIdInput(String(user.id));
    setUserResults(null);
    setAddError(null);
  };

  const addMember = async (): Promise<void> => {
    if (!project || adding) return;
    const userId = Number(userIdInput);
    if (!Number.isInteger(userId) || userId <= 0) {
      setAddError('请输入有效的用户 ID。');
      return;
    }

    setAdding(true);
    setAddError(null);
    try {
      await addProjectMember(project.id, {userId, role: addRole});
      toast.success(`已将用户 #${userId} 加入项目。`);
      setUserIdInput('');
      setSelectedUser(null);
      setAddRole('member');
      setReloadKey((value) => value + 1);
      onChanged();
    } catch (caught) {
      const detail = describeApiError(caught);
      setAddError(
        detail.code === 'conflict' ? '该用户已经是项目成员，或账号当前不可用。' : detail.message
      );
    } finally {
      setAdding(false);
    }
  };

  const changeRole = async (
    member: ProjectMemberView,
    role: Exclude<ProjectMemberRole, 'owner'>
  ): Promise<void> => {
    if (!project || roleBusy !== null || member.role === role) return;
    setRoleBusy(member.userId);
    setError(null);
    try {
      const updated = await updateProjectMember(project.id, member.userId, role);
      setMembers((current) =>
        current?.map((item) => (item.userId === updated.userId ? updated : item)) ?? current
      );
      toast.success(`已将 ${member.user.displayName} 设为${memberRoleLabel(role)}。`);
      if (member.userId === currentUser?.id) onChanged();
    } catch (caught) {
      setError(describeApiError(caught).message);
    } finally {
      setRoleBusy(null);
    }
  };

  const removeMember = async (): Promise<void> => {
    if (!project || !removeTarget || removing) return;
    setRemoving(true);
    setError(null);
    try {
      await removeProjectMember(project.id, removeTarget.userId);
      toast.success(`已移除成员 ${removeTarget.user.displayName}。`);
      setRemoveTarget(null);
      setReloadKey((value) => value + 1);
      onChanged();
    } catch (caught) {
      setError(describeApiError(caught).message);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!adding && !removing) onOpenChange(next);
        }}
      >
        <DialogContent className="w-[min(calc(100vw-2rem),58rem)] max-h-[90vh] overflow-hidden p-0">
          <div className="flex max-h-[90vh] min-h-0 flex-col">
            <header className="shrink-0 border-b border-border px-5 py-4 pr-12 sm:px-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="grid size-9 place-items-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]">
                  <Users className="size-4" aria-hidden />
                </span>
                <DialogTitle className="text-base">项目成员</DialogTitle>
                {project && <Badge tone="neutral">{project.code}</Badge>}
              </div>
              <DialogDescription className="mt-1.5">
                {project ? `管理「${project.name}」的成员与角色权限。` : '管理项目成员与角色权限。'}
              </DialogDescription>
              {members && (
                <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  <span className="rounded-full border border-border bg-muted/45 px-2.5 py-1">
                    共 {members.length} 名成员
                  </span>
                  <span className="rounded-full border border-border bg-muted/45 px-2.5 py-1">
                    负责人 · {members.find((member) => member.role === 'owner')?.user.displayName ?? project?.owner.displayName ?? '—'}
                  </span>
                  {!canManage && (
                    <span className="rounded-full border border-border bg-muted/45 px-2.5 py-1">只读</span>
                  )}
                </div>
              )}
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {error && (
                <div className="mb-3">
                  <ErrorText compact={false}>{error}</ErrorText>
                </div>
              )}

              {loading ? (
                <div className="grid gap-2">
                  {[0, 1, 2].map((index) => (
                    <div key={index} className="flex items-center gap-3 rounded-xl border border-border px-3.5 py-3">
                      <Skeleton className="size-9 rounded-full" />
                      <div className="flex-1">
                        <Skeleton className="h-3 w-40" />
                        <Skeleton className="mt-2 h-2.5 w-56" />
                      </div>
                      <Skeleton className="h-8 w-24" />
                    </div>
                  ))}
                </div>
              ) : error && !members ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-muted-foreground">成员列表加载失败。</p>
                  <Button className="mt-3" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                    重新加载
                  </Button>
                </div>
              ) : members?.length ? (
                <div className="overflow-hidden rounded-xl border border-border">
                  {members.map((member, index) => {
                    const isOwner = member.role === 'owner';
                    const isSelf = member.userId === currentUser?.id;
                    const busy = roleBusy === member.userId;
                    return (
                      <div
                        key={member.id}
                        className={cn(
                          'flex flex-wrap items-center gap-3 px-3.5 py-3 transition-colors hover:bg-muted/25 sm:flex-nowrap',
                          index > 0 && 'border-t border-border'
                        )}
                      >
                        <MemberAvatar name={member.user.displayName} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium">{member.user.displayName}</span>
                            {isSelf && <Badge tone="info">你</Badge>}
                            {isOwner && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--primary)]">
                                <Crown className="size-3" aria-hidden />
                                负责人
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            @{member.user.username} · {member.user.email} · ID {member.userId}
                          </p>
                        </div>

                        <div className="ml-12 flex items-center gap-2 sm:ml-0">
                          {isOwner || !canManage ? (
                            <Badge tone={isOwner ? 'success' : 'neutral'} className="min-w-20 justify-center">
                              {memberRoleLabel(member.role)}
                            </Badge>
                          ) : (
                            <select
                              value={member.role}
                              disabled={busy}
                              aria-label={`设置 ${member.user.displayName} 的角色`}
                              className="h-8 min-w-28 rounded-md border border-border bg-background px-2 text-xs outline-none focus:border-[var(--primary-border)] focus:ring-2 focus:ring-[var(--primary-ring)] disabled:opacity-50"
                              onChange={(event) =>
                                void changeRole(
                                  member,
                                  event.target.value as Exclude<ProjectMemberRole, 'owner'>
                                )
                              }
                            >
                              <option value="member">成员</option>
                              <option value="admin">项目管理员</option>
                            </select>
                          )}
                          {busy && <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" aria-label="正在更新" />}
                        </div>

                        <span className="hidden w-20 shrink-0 text-right text-[11px] text-muted-foreground lg:block">
                          {formatRelativeTime(member.createdAt)}
                        </span>

                        <button
                          type="button"
                          disabled={isOwner || !canManage || busy || removing}
                          title={isOwner ? '不能移除项目负责人' : '移除成员'}
                          aria-label={isOwner ? '不能移除项目负责人' : `移除 ${member.user.displayName}`}
                          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-600 disabled:pointer-events-none disabled:opacity-30 dark:hover:text-red-400"
                          onClick={() => setRemoveTarget(member)}
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
                  <Users className="mx-auto size-7 text-muted-foreground" aria-hidden />
                  <p className="mt-2 text-sm font-medium">还没有项目成员</p>
                  <p className="mt-1 text-xs text-muted-foreground">添加成员后即可共享项目访问权限。</p>
                </div>
              )}
            </div>

            {canManage && (
              <footer className="shrink-0 border-t border-border bg-muted/20 px-5 py-4 sm:px-6">
                <div className="flex items-center gap-2">
                  <UserPlus className="size-4 text-[var(--primary)]" aria-hidden />
                  <p className="text-xs font-semibold">添加项目成员</p>
                </div>

                {currentUser?.role === 'admin' && (
                  <div className="mt-3">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                        <input
                          value={userQuery}
                          disabled={adding}
                          placeholder="按用户名或邮箱查找用户"
                          className={`${INPUT_CLASS} pl-8`}
                          onChange={(event) => setUserQuery(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              void searchUsers();
                            }
                          }}
                        />
                      </div>
                      <Button variant="outline" disabled={!userQuery.trim() || searchingUsers || adding} onClick={() => void searchUsers()}>
                        {searchingUsers ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <Search className="size-3.5" aria-hidden />}
                        查找
                      </Button>
                    </div>
                    {userSearchError && <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400">{userSearchError}</p>}
                    {userResults && (
                      <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-border bg-card">
                        {userResults.length === 0 ? (
                          <p className="px-3 py-3 text-xs text-muted-foreground">没有找到匹配的活跃用户。</p>
                        ) : (
                          userResults.map((user) => (
                            <button
                              key={user.id}
                              type="button"
                              className="flex w-full items-center gap-2.5 border-b border-border px-3 py-2 text-left last:border-0 hover:bg-muted/50"
                              onClick={() => chooseUser(user)}
                            >
                              <MemberAvatar name={user.displayName} />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-medium">{user.displayName}</span>
                                <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                                  @{user.username} · {user.email} · ID {user.id}
                                </span>
                              </span>
                              <span className="text-[10px] text-muted-foreground">选择</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <label className="grid min-w-0 flex-1 gap-1 text-[11px] font-medium text-muted-foreground">
                    用户
                    {selectedUser ? (
                      <span className="flex h-9 items-center gap-2 rounded-lg border border-[var(--primary-border)] bg-[var(--primary-soft)] px-2.5 text-xs text-[var(--primary-soft-foreground)]">
                        <UserRound className="size-3.5 shrink-0" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">
                          {selectedUser.displayName} · 用户 ID {selectedUser.id}
                        </span>
                        <button
                          type="button"
                          className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10"
                          aria-label="清除已选用户"
                          onClick={() => {
                            setSelectedUser(null);
                            setUserIdInput('');
                          }}
                        >
                          <X className="size-3.5" aria-hidden />
                        </button>
                      </span>
                    ) : (
                      <input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={userIdInput}
                        disabled={adding}
                        placeholder="请输入用户 ID"
                        className={INPUT_CLASS}
                        onChange={(event) => {
                          setUserIdInput(event.target.value);
                          setAddError(null);
                        }}
                      />
                    )}
                  </label>
                  <label className="grid w-full gap-1 text-[11px] font-medium text-muted-foreground sm:w-36">
                    角色
                    <select
                      value={addRole}
                      disabled={adding}
                      className="h-9 rounded-lg border border-border bg-background px-2.5 text-sm outline-none focus:border-[var(--primary-border)] focus:ring-2 focus:ring-[var(--primary-ring)] disabled:opacity-60"
                      onChange={(event) => setAddRole(event.target.value as Exclude<ProjectMemberRole, 'owner'>)}
                    >
                      <option value="member">成员</option>
                      <option value="admin">项目管理员</option>
                    </select>
                  </label>
                  <Button
                    variant="default"
                    className="h-9 shrink-0"
                    disabled={adding || !userIdInput.trim()}
                    onClick={() => void addMember()}
                  >
                    {adding ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <UserPlus className="size-3.5" aria-hidden />}
                    {adding ? '正在添加…' : '添加成员'}
                  </Button>
                </div>
                <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
                  {currentUser?.role === 'admin'
                    ? '可以搜索平台用户，也可以直接填写用户 ID。'
                    : '请填写已存在的用户 ID；用户账号需由平台管理员提前创建。'}
                </p>
                {addError && <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400">{addError}</p>}
              </footer>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(next) => {
          if (!next && !removing) setRemoveTarget(null);
        }}
        title="移除项目成员"
        description={
          removeTarget
            ? `确定将「${removeTarget.user.displayName}」从项目「${project?.name ?? ''}」中移除吗？移除后该用户将失去此项目的访问权限。`
            : ''
        }
        confirmLabel={removing ? '正在移除…' : '移除成员'}
        cancelLabel="取消"
        destructive
        disabled={removing}
        onConfirm={() => void removeMember()}
      />
    </>
  );
}
