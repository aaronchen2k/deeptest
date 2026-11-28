import * as React from 'react';
import {cn} from '@/lib/utils';

type ButtonVariant = 'default' | 'outline' | 'ghost' | 'destructive';
type ButtonSize = 'default' | 'sm' | 'icon';

const variantClasses: Record<ButtonVariant, string> = {
  default: 'bg-primary text-primary-foreground hover:opacity-90',
  outline: 'border border-border bg-card text-foreground hover:bg-muted',
  ghost: 'text-foreground hover:bg-muted',
  destructive: 'text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950',
};

const sizeClasses: Record<ButtonSize, string> = {
  default: '',
  sm: 'h-7 px-2.5 text-xs',
  icon: 'size-7 px-0',
};

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
  }
>(({className, variant = 'outline', size = 'default', type = 'button', ...props}, ref) => (
  <button
    ref={ref}
    type={type}
    className={cn(
      'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
      variantClasses[variant],
      sizeClasses[size],
      className
    )}
    {...props}
  />
));
Button.displayName = 'Button';
