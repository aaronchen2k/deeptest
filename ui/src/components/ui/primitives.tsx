import type {HTMLAttributes, ReactNode} from 'react';
import {cn} from '@/lib/utils';

export function Panel({className, ...props}: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn('rounded-xl border border-border bg-card p-4 text-card-foreground', className)}
      {...props}
    />
  );
}

export function PageStack({className, ...props}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-3.5', className)} {...props} />;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  actionsClassName,
  className,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  actionsClassName?: string;
  className?: string;
}) {
  return (
    <div className={cn('flex min-h-10 flex-wrap items-start gap-3', className)}>
      <div className="min-w-0 flex-1">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-xs leading-5 text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className={cn('flex items-center gap-2', actionsClassName)}>{actions}</div>}
    </div>
  );
}

export function SectionTitle({className, ...props}: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-[15px] font-semibold text-foreground', className)} {...props} />;
}

const badgeTones = {
  neutral: 'bg-muted text-muted-foreground',
  success: 'bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]',
  danger: 'bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]',
  info: 'bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]',
  warning: 'bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]',
} as const;

export type BadgeTone = keyof typeof badgeTones;

export function Badge({
  tone = 'neutral',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & {tone?: BadgeTone}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] leading-4',
        badgeTones[tone],
        className
      )}
      {...props}
    />
  );
}

export function EmptyState({children, compact = false}: {children: ReactNode; compact?: boolean}) {
  return (
    <div
      className={cn(
        'rounded-lg text-center text-xs text-muted-foreground',
        compact ? 'px-3 py-4' : 'px-5 py-11'
      )}
    >
      {children}
    </div>
  );
}

export function ErrorText({children, compact = true}: {children: ReactNode; compact?: boolean}) {
  return (
    <div
      role="alert"
      className={cn(
        'min-w-0 max-w-full whitespace-pre-wrap break-words text-danger [overflow-wrap:anywhere]',
        compact ? 'text-xs' : 'rounded-lg border border-[var(--primary-border)] bg-[var(--primary-soft)] px-3 py-2.5'
      )}
    >
      {children}
    </div>
  );
}

export function RequiredMark(): React.JSX.Element {
  return (
    <span className="ml-0.5 text-danger" aria-hidden="true">
      *
    </span>
  );
}

export function Notice({children, compact = false}: {children: ReactNode; compact?: boolean}) {
  return (
    <div
      className={cn(
        'rounded-lg border border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]',
        compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2.5 text-xs'
      )}
    >
      {children}
    </div>
  );
}
