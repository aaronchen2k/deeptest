'use client';
import {MoonStar, SunMedium} from 'lucide-react';
import {useEffect, useState} from 'react';
import {cn} from '@/lib/utils';

const THEME_KEY = 'deeptest.theme';

export function ThemeToggle({className}: {className?: string}): React.JSX.Element {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);

  const toggle = (): void => {
    const next = !dark;
    document.documentElement.classList.toggle('dark', next);
    window.localStorage.setItem(THEME_KEY, next ? 'dark' : 'light');
    setDark(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      className={cn(
        'inline-flex size-8 items-center justify-center rounded-md border border-border bg-card text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
      title={dark ? '切换到浅色模式' : '切换到深色模式'}
      aria-label={dark ? '切换到浅色模式' : '切换到深色模式'}
    >
      <MoonStar className="size-4 dark:hidden" aria-hidden />
      <SunMedium className="hidden size-4 dark:block" aria-hidden />
    </button>
  );
}
