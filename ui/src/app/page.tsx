'use client';
import {useRouter} from 'next/navigation';
import {useEffect} from 'react';
import {BrandMark} from '@/components/brand-mark';

export default function HomePage(): React.JSX.Element {
  const router = useRouter();

  useEffect(() => {
    router.replace('/projects');
  }, [router]);

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--background)]">
      <div className="flex flex-col items-center gap-4">
        <BrandMark className="size-12 rounded-xl" />
        <div className="text-center">
          <p className="text-base font-semibold tracking-tight">DeepTest</p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">正在进入控制台…</p>
        </div>
      </div>
    </main>
  );
}
