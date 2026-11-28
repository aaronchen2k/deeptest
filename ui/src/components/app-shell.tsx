'use client';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  LogOut,
  Pin,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import {usePathname, useRouter} from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {listProjects, type ProjectView} from '@/lib/api';
import {useAuthStore} from '@/lib/auth-store';
import {initials, userRoleLabel} from '@/lib/projects';
import {cn} from '@/lib/utils';
import {BrandLogo} from './brand-logo';
import {ThemeToggle} from './theme-toggle';
import {useToast} from './ui/toast';

const RAIL_WIDTH = 48;
const RAIL_EXPANDED_WIDTH = 168;
const RAIL_CLOSE_DELAY_MS = 300;
const RAIL_PINNED_KEY = 'deeptest.rail.pinned';
const RAIL_COLLAPSED_KEY = 'deeptest.rail.collapsed';
const CURRENT_PROJECT_KEY = 'deeptest.current-project';

type RailState = {pinned: boolean; collapsed: boolean};

function readRailState(): RailState {
  const storedPinned = window.localStorage.getItem(RAIL_PINNED_KEY);
  return {
    pinned: storedPinned === null ? true : storedPinned === 'true',
    collapsed: window.localStorage.getItem(RAIL_COLLAPSED_KEY) === 'true',
  };
}

function writeRailState(state: RailState): void {
  window.localStorage.setItem(RAIL_PINNED_KEY, String(state.pinned));
  window.localStorage.setItem(RAIL_COLLAPSED_KEY, String(state.collapsed));
}

function RailLink({
  href,
  label,
  icon: Icon,
  expanded,
}: {
  href: string;
  label: string;
  icon: typeof FolderKanban;
  expanded: boolean;
}): React.JSX.Element {
  const pathname = usePathname() ?? '';
  const selected = pathname === href || pathname.startsWith(`${href}/`);

  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={selected ? 'page' : undefined}
      title={label}
      className={cn(
        'flex h-10 w-full shrink-0 items-center gap-3 rounded-md px-[15px] transition-colors',
        selected
          ? 'bg-[var(--muted)] text-[var(--foreground)]'
          : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
      )}
    >
      <Icon aria-hidden size={17} className="shrink-0" />
      <span className={expanded ? 'min-w-0 truncate text-sm' : 'sr-only'}>{label}</span>
    </Link>
  );
}

export function AppShell({children}: {children: ReactNode}): React.JSX.Element {
  const router = useRouter();
  const toast = useToast();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  const [rail, setRail] = useState<RailState>({pinned: true, collapsed: false});
  const [hovered, setHovered] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [projectStatus, setProjectStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [currentProjectId, setCurrentProjectId] = useState<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const projectMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRail(readRailState());
    return () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []);

  const loadProjects = useCallback(async (): Promise<void> => {
    setProjectStatus('loading');
    try {
      const result = await listProjects({page: 1, pageSize: 100});
      setProjects(result.items);
      setCurrentProjectId((current) => {
        const stored = Number(window.localStorage.getItem(CURRENT_PROJECT_KEY));
        const candidate =
          current ?? (Number.isInteger(stored) && stored > 0 ? stored : null);
        const next =
          candidate && result.items.some((project) => project.id === candidate)
            ? candidate
            : result.items[0]?.id ?? null;
        if (next) window.localStorage.setItem(CURRENT_PROJECT_KEY, String(next));
        else window.localStorage.removeItem(CURRENT_PROJECT_KEY);
        return next;
      });
      setProjectStatus('ready');
    } catch {
      setProjects([]);
      setCurrentProjectId(null);
      setProjectStatus('error');
    }
  }, []);

  useEffect(() => {
    void loadProjects();
    const refreshProjects = (): void => {
      void loadProjects();
    };
    window.addEventListener('deeptest:projects-changed', refreshProjects);
    return () => window.removeEventListener('deeptest:projects-changed', refreshProjects);
  }, [loadProjects]);

  useEffect(() => {
    if (!projectMenuOpen && !accountMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      if (
        projectMenuOpen &&
        !projectMenuRef.current?.contains(event.target as Node)
      ) {
        setProjectMenuOpen(false);
      }
      if (
        accountMenuOpen &&
        !accountMenuRef.current?.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [accountMenuOpen, projectMenuOpen]);

  const cancelClose = useCallback((): void => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);

  const scheduleClose = useCallback((): void => {
    cancelClose();
    if (rail.pinned) return;
    closeTimer.current = window.setTimeout(() => setHovered(false), RAIL_CLOSE_DELAY_MS);
  }, [cancelClose, rail.pinned]);

  const expanded = rail.pinned ? !rail.collapsed : hovered;
  const railWidth = expanded ? RAIL_EXPANDED_WIDTH : RAIL_WIDTH;
  const currentProject = projects.find((project) => project.id === currentProjectId) ?? null;
  const currentProjectName =
    currentProject?.name ??
    (projectStatus === 'loading'
      ? '加载项目…'
      : projectStatus === 'error'
        ? '项目管理'
        : '暂无项目');

  const togglePinned = (): void => {
    const next = {...rail, pinned: !rail.pinned};
    setRail(next);
    writeRailState(next);
    if (!next.pinned) setHovered(false);
  };

  const toggleCollapsed = (): void => {
    const next = {...rail, collapsed: !rail.collapsed};
    setRail(next);
    writeRailState(next);
  };

  const selectProject = (project: ProjectView): void => {
    setCurrentProjectId(project.id);
    window.localStorage.setItem(CURRENT_PROJECT_KEY, String(project.id));
    setProjectMenuOpen(false);
    toast.info(`已切换到项目「${project.name}」。`);
  };

  const signOut = (): void => {
    setAccountMenuOpen(false);
    logout();
    toast.success('已退出登录');
    router.replace('/login');
  };

  return (
    <div className="grid h-[100dvh] overflow-hidden bg-[var(--background)] max-[720px]:block">
      <div
        className="grid h-full min-h-0 max-[720px]:block"
        style={{gridTemplateColumns: `${railWidth}px minmax(0, 1fr)`}}
      >
        <aside
          className="relative col-start-1 row-start-1 flex h-full min-w-0 flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--card)] transition-[width] duration-200 ease-out max-[720px]:hidden"
          style={{width: railWidth}}
          onPointerEnter={() => {
            cancelClose();
            setHovered(true);
          }}
          onPointerLeave={scheduleClose}
        >
          <div
            className={cn(
              'flex h-12 shrink-0 items-center',
              expanded ? 'justify-between px-2.5' : 'justify-center'
            )}
          >
            <Link
              href="/projects"
              title="DeepTest"
              className={cn(
                'flex min-w-0 items-center',
                expanded ? 'h-8 flex-1 gap-2' : 'size-8 justify-center'
              )}
            >
              {expanded ? (
                <BrandLogo className="h-[20px] max-w-[108px]" />
              ) : (
                <Image
                  src="/brand/brand-mark.png"
                  alt=""
                  aria-hidden="true"
                  width={57}
                  height={53}
                  className="size-7 object-contain"
                />
              )}
            </Link>
            {expanded && (
              <button
                type="button"
                className={cn(
                  'grid size-7 shrink-0 place-items-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]',
                  rail.pinned && 'text-[var(--foreground)]'
                )}
                title={rail.pinned ? '取消固定侧边栏' : '固定侧边栏'}
                aria-label={rail.pinned ? '取消固定侧边栏' : '固定侧边栏'}
                aria-pressed={rail.pinned}
                onClick={togglePinned}
              >
                <Pin
                  aria-hidden
                  size={15}
                  fill={rail.pinned ? 'currentColor' : 'none'}
                />
              </button>
            )}
          </div>

          <nav
            className="flex min-h-0 w-full flex-1 flex-col gap-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            aria-label="主导航"
          >
            <RailLink
              href="/projects"
              label="项目管理"
              icon={FolderKanban}
              expanded={expanded}
            />
          </nav>

          <div className="mt-auto flex w-full justify-center border-t border-[var(--border)] py-2">
            <div className="flex size-9 items-center justify-center">
              <ThemeToggle className="size-7 border-0 bg-transparent" />
            </div>
          </div>

          {rail.pinned && (
            <button
              type="button"
              className="absolute top-1/2 right-0 z-20 grid h-8 w-4 -translate-y-1/2 place-items-center rounded-l border-y border-l border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
              title={expanded ? '收起侧边栏' : '展开侧边栏'}
              aria-label={expanded ? '收起侧边栏' : '展开侧边栏'}
              aria-pressed={expanded}
              onClick={toggleCollapsed}
            >
              {expanded ? (
                <ChevronLeft aria-hidden size={14} />
              ) : (
                <ChevronRight aria-hidden size={14} />
              )}
            </button>
          )}
        </aside>

        <section className="relative col-start-2 row-start-1 flex min-h-0 min-w-0 flex-col max-[720px]:col-start-1">
          <div className="absolute top-0 right-0 z-20 flex h-12 w-auto max-w-[min(94vw,390px)] items-center justify-end gap-3 bg-[var(--background)] pt-2 pl-1.5 pr-4 max-[720px]:h-11 max-[720px]:pr-3">
            <div ref={projectMenuRef} className="relative min-w-0">
              <button
                type="button"
                aria-label="切换项目"
                aria-haspopup="menu"
                aria-expanded={projectMenuOpen}
                title={currentProjectName}
                className="inline-flex h-7 min-w-0 max-w-44 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--muted)]"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setProjectMenuOpen((open) => !open);
                }}
              >
                <span className="grid size-4 shrink-0 place-items-center rounded bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]">
                  <FolderKanban aria-hidden size={11} />
                </span>
                <span className="min-w-0 truncate">{currentProjectName}</span>
                <ChevronDown
                  aria-hidden
                  size={13}
                  className="shrink-0 text-[var(--muted-foreground)]"
                />
              </button>

              {projectMenuOpen && (
                <div
                  role="menu"
                  aria-label="切换项目"
                  className="absolute top-full right-0 z-30 mt-1 w-64 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] p-1 shadow-2xl"
                >
                  <div className="px-2 py-1 text-[11px] text-[var(--muted-foreground)]">
                    切换项目
                  </div>
                  <div className="max-h-64 overflow-y-auto">
                    {projectStatus === 'loading' ? (
                      <p className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
                        正在加载项目…
                      </p>
                    ) : projectStatus === 'error' ? (
                      <button
                        type="button"
                        className="block w-full rounded-md px-2 py-2 text-left text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                        onClick={() => void loadProjects()}
                      >
                        项目加载失败，点击重试
                      </button>
                    ) : projects.length === 0 ? (
                      <p className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
                        还没有项目，请先创建项目。
                      </p>
                    ) : (
                      projects.map((project) => (
                        <button
                          key={project.id}
                          type="button"
                          role="menuitem"
                          className={cn(
                            'flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs',
                            project.id === currentProjectId
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]'
                              : 'hover:bg-[var(--muted)]'
                          )}
                          onClick={() => selectProject(project)}
                        >
                          <span className="grid size-5 shrink-0 place-items-center rounded bg-[var(--muted)] text-[9px] font-semibold">
                            {initials(project.name)}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{project.name}</span>
                          <span className="shrink-0 font-mono text-[10px] text-[var(--muted-foreground)]">
                            {project.code}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                  <div className="mt-1 border-t border-[var(--border)] pt-1">
                    <Link
                      href="/projects"
                      role="menuitem"
                      className="block rounded-md px-2 py-1.5 text-xs hover:bg-[var(--muted)]"
                      onClick={() => setProjectMenuOpen(false)}
                    >
                      项目管理
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                aria-label="账户菜单"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                title={user?.displayName ?? user?.username}
                className="grid size-7 place-items-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-soft-foreground)] outline-none transition-shadow hover:ring-2 hover:ring-[var(--primary-ring)] focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                onClick={() => {
                  setProjectMenuOpen(false);
                  setAccountMenuOpen((open) => !open);
                }}
              >
                {initials(user?.displayName ?? user?.username ?? '用户')}
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  className="absolute top-full right-0 z-30 mt-1 w-64 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] p-1 shadow-2xl"
                >
                  <div className="rounded-md bg-[var(--muted)]/60 px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-8 place-items-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-soft-foreground)]">
                        {initials(user?.displayName ?? user?.username ?? '用户')}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold">
                          {user?.displayName ?? user?.username}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] text-[var(--muted-foreground)]">
                          {user?.email}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 inline-flex rounded-full border border-[var(--primary-border)] bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--primary-soft-foreground)]">
                      {user ? userRoleLabel(user) : '—'}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={signOut}
                    className="mt-1 flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-[var(--muted-foreground)] transition-colors hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400"
                  >
                    <LogOut aria-hidden size={14} />
                    退出登录
                  </button>
                </div>
              )}
            </div>
          </div>

          <main className="min-h-0 flex-1 overflow-y-auto p-4 max-[720px]:p-3">{children}</main>
        </section>
      </div>
    </div>
  );
}
