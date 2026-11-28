'use client';
import {Eye, EyeOff, LoaderCircle} from 'lucide-react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect, useState} from 'react';
import {useAuthStore} from '@/lib/auth-store';
import {describeApiError} from '@/lib/api';
import {readAuthToken} from '@/lib/token-storage';
import {BrandLogo} from './brand-logo';
import {ThemeToggle} from './theme-toggle';
import {Button} from './ui/button';
import {useToast} from './ui/toast';

const INPUT_CLASS =
  'h-9 w-full rounded-md border border-border bg-muted/35 px-2.5 text-sm text-foreground outline-none transition-[border-color,box-shadow,background-color] placeholder:text-muted-foreground hover:border-[var(--primary-border)] focus:border-primary focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-red-500/60 aria-invalid:ring-1 aria-invalid:ring-red-500/15';

export function LoginScreen(): React.JSX.Element {
  const router = useRouter();
  const toast = useToast();
  const login = useAuthStore((state) => state.login);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (readAuthToken()) router.replace('/projects');
  }, [router]);

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const normalizedIdentifier = identifier.trim();
    if (!normalizedIdentifier || !password) {
      setError('请输入账号和密码。');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await login(normalizedIdentifier, password);
      toast.success('登录成功，欢迎回来。');
      router.replace('/projects');
    } catch (caught) {
      const detail = describeApiError(caught);
      setError(detail.status === 401 ? '账号或密码错误，请检查后重试。' : detail.message);
    } finally {
      setBusy(false);
    }
  };

  const clearError = (): void => {
    if (error) setError(null);
  };

  return (
    <main className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-[var(--background)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,var(--primary-soft),transparent_38%)] opacity-70 dark:opacity-35"
      />

      <header className="relative z-10 flex h-16 shrink-0 items-center justify-between border-b border-[var(--border)] px-5 sm:px-8">
        <Link href="/login" aria-label="DeepTest" className="inline-flex items-center">
          <BrandLogo className="h-5 sm:h-6" />
        </Link>
        <ThemeToggle className="bg-[var(--card)]" />
      </header>

      <div className="relative z-10 flex flex-1 items-center justify-center px-4 py-10 sm:py-16">
        <section className="w-full max-w-[25rem]">
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-[0_24px_70px_-48px_var(--primary-glow)] sm:p-8">
            <h1 className="mb-7 text-xl font-semibold tracking-[-0.03em] text-[var(--foreground)]">
              登录 DeepTest
            </h1>

            <form onSubmit={(event) => void submit(event)} className="grid gap-4">
              <label className="grid gap-1.5">
                <span className="text-xs font-medium text-[var(--muted-foreground)]">账号</span>
                <input
                  autoFocus
                  autoComplete="username"
                  value={identifier}
                  disabled={busy}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'login-error' : undefined}
                  onChange={(event) => {
                    setIdentifier(event.target.value);
                    clearError();
                  }}
                  placeholder="用户名或邮箱"
                  className={INPUT_CLASS}
                />
              </label>

              <label className="grid gap-1.5">
                <span className="text-xs font-medium text-[var(--muted-foreground)]">密码</span>
                <span className="relative block">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    disabled={busy}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'login-error' : undefined}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      clearError();
                    }}
                    placeholder="输入登录密码"
                    className={`${INPUT_CLASS} pr-9`}
                  />
                  <button
                    type="button"
                    className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:ring-1 focus-visible:ring-ring"
                    title={showPassword ? '隐藏密码' : '显示密码'}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
                  </button>
                </span>
              </label>

              {error && (
                <div
                  id="login-error"
                  role="alert"
                  className="rounded-md border border-red-500/25 bg-red-500/[0.06] px-2.5 py-2 text-xs leading-5 text-red-700 dark:text-red-300"
                >
                  {error}
                </div>
              )}

              <Button
                type="submit"
                variant="default"
                disabled={busy}
                className="mt-1 h-9 w-full rounded-md text-sm"
              >
                {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
                {busy ? '正在登录…' : '登录'}
              </Button>
            </form>

            <div className="mt-6 border-t border-[var(--border)] pt-4 text-center text-xs text-[var(--muted-foreground)]">
              还没有账号？
              <button
                type="button"
                className="ml-1 rounded-sm font-medium text-[var(--primary)] underline-offset-4 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
                onClick={() => toast.info('注册功能即将开放，请联系平台管理员创建账号。')}
              >
                注册
              </button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
