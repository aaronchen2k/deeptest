'use client';
import {useRouter} from 'next/navigation';
import {useEffect, type ReactNode} from 'react';
import {AppShell} from '@/components/app-shell';
import {BrandMark} from '@/components/brand-mark';
import {useAuthStore} from '@/lib/auth-store';

export default function ConsoleLayout({children}: {children: ReactNode}): React.JSX.Element {
  const router = useRouter();
  const status = useAuthStore((state) => state.status);
  const hydrate = useAuthStore((state) => state.hydrate);
  const logout = useAuthStore((state) => state.logout);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (status !== 'anonymous') return;
    router.replace('/login');
  }, [router, status]);

  useEffect(() => {
    const handleUnauthorized = (): void => {
      logout();
      router.replace('/login');
    };
    window.addEventListener('deeptest:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('deeptest:unauthorized', handleUnauthorized);
  }, [logout, router]);

  if (status !== 'authenticated') {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--background)]">
        <div className="flex flex-col items-center gap-4 text-center">
          <BrandMark className="size-12 rounded-xl" />
          <div>
            <p className="text-sm font-medium">正在验证登录状态…</p>
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              {status === 'anonymous' ? '即将前往登录页' : '请稍候'}
            </p>
          </div>
        </div>
      </main>
    );
  }

  return <AppShell>{children}</AppShell>;
}
