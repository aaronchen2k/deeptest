export type ToastTone = 'success' | 'error' | 'info';

export type ToastItem = {
  id: number;
  message: string;
  tone: ToastTone;
  durationMs: number;
};

/**
 * A repeated toast replaces every earlier copy with the same message, so the queue never
 * stacks duplicate notifications. The newest copy moves to the end and keeps its own timer.
 */
export function appendToast(items: ToastItem[], next: ToastItem): ToastItem[] {
  return [...items.filter((item) => item.message !== next.message), next];
}
