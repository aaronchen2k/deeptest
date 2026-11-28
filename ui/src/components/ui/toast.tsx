'use client';

import {CheckCircle2, Info, X, XCircle} from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {cn} from '@/lib/utils';
import {appendToast, type ToastItem, type ToastTone} from '@/lib/toast-queue';

type ToastOptions = {durationMs?: number};
type ToastValue = {
  success(message: string, options?: ToastOptions): void;
  error(message: string, options?: ToastOptions): void;
  info(message: string, options?: ToastOptions): void;
};

const DEFAULT_DURATION_MS = 4_000;
const EXIT_DURATION_MS = 300;

const noop = (): void => undefined;
const Context = createContext<ToastValue>({success: noop, error: noop, info: noop});
let nextToastId = 0;

function createToastId(): number {
  nextToastId += 1;
  return nextToastId;
}

const TONE_STYLE = {
  success: {
    Icon: CheckCircle2,
    icon: 'text-[var(--primary)]',
    border: 'border-[var(--primary-border)]',
  },
  error: {
    Icon: XCircle,
    icon: 'text-[var(--primary)]',
    border: 'border-[var(--primary-border)]',
  },
  info: {
    Icon: Info,
    icon: 'text-[var(--primary)]',
    border: 'border-[var(--primary-border)]',
  },
} as const;

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: number) => void;
}): React.JSX.Element {
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const removeTimerRef = useRef<number | null>(null);
  const {Icon, icon, border} = TONE_STYLE[item.tone];

  const startLeave = useCallback((): void => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    removeTimerRef.current = window.setTimeout(() => onDismiss(item.id), EXIT_DURATION_MS);
  }, [item.id, onDismiss]);

  useEffect(() => {
    const timer = window.setTimeout(startLeave, item.durationMs);
    return () => {
      window.clearTimeout(timer);
      if (removeTimerRef.current !== null) window.clearTimeout(removeTimerRef.current);
    };
  }, [item.durationMs, startLeave]);

  return (
    <div
      className={cn(
        'max-h-[40rem] overflow-hidden transition-all duration-300 ease-out',
        leaving ? '-mt-2 max-h-0 -translate-y-3 opacity-0' : 'mt-0 translate-y-0 opacity-100'
      )}
    >
      <div
        role={item.tone === 'error' ? 'alert' : 'status'}
        className={cn(
          'flex items-start gap-3 rounded-xl border bg-[var(--card)] px-4 py-3 text-sm text-[var(--foreground)] shadow-[0_12px_32px_var(--primary-glow)]',
          border
        )}
      >
        <Icon className={cn('mt-0.5 size-4 shrink-0', icon)} aria-hidden />
        <p className="min-w-0 flex-1 break-words leading-5">{item.message}</p>
        <button
          type="button"
          aria-label="关闭提示"
          title="关闭提示"
          className="-mr-1 -mt-1 rounded-md p-1 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--primary)]"
          onClick={startLeave}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

export function ToastProvider({children}: {children: ReactNode}): React.JSX.Element {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number): void => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const show = useCallback((message: string, tone: ToastTone, durationMs = DEFAULT_DURATION_MS): void => {
    setItems((current) => appendToast(current, {id: createToastId(), message, tone, durationMs}));
  }, []);

  const value = useMemo(
    () => ({
      success: (message: string, options?: ToastOptions) => show(message, 'success', options?.durationMs),
      error: (message: string, options?: ToastOptions) => show(message, 'error', options?.durationMs),
      info: (message: string, options?: ToastOptions) => show(message, 'info', options?.durationMs),
    }),
    [show]
  );

  return (
    <Context.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-5 left-1/2 z-[1600] flex w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2"
      >
        {items.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </Context.Provider>
  );
}

export function useToast(): ToastValue {
  return useContext(Context);
}
