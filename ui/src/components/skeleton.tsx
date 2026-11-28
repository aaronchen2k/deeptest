export function Skeleton({className = ''}: {className?: string}): React.JSX.Element {
  return <div className={`animate-pulse rounded bg-[var(--muted)] ${className}`} />;
}
