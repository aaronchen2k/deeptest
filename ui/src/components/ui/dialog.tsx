'use client';
import * as React from 'react';
import * as Primitive from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import {cn} from '@/lib/cn';

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

type DialogContentProps = React.ComponentPropsWithoutRef<typeof Primitive.Content> & {
  hideClose?: boolean;
  fullscreen?: boolean;
};

export const DialogContent = React.forwardRef<React.ElementRef<typeof Primitive.Content>, DialogContentProps>(
  ({className, hideClose = false, fullscreen = false, children, ...props}, ref) => (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-[1200] bg-black/55 backdrop-blur-sm" />
      <Primitive.Content
        ref={ref}
        className={cn(
          fullscreen
            ? 'fixed inset-0 z-[1200] h-screen w-screen max-w-none translate-x-0 translate-y-0 rounded-none border-0 bg-[var(--card)] p-4 shadow-none outline-none'
            : 'fixed top-1/2 left-1/2 z-[1200] w-[min(calc(100vw-2rem),48rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-2xl outline-none',
          className
        )}
        {...props}
      >
        {children}
        {!hideClose ? (
          <Primitive.Close
            className="absolute top-4 right-4 rounded-md p-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
            aria-label="关闭"
          >
            <X className="size-4" />
          </Primitive.Close>
        ) : null}
      </Primitive.Content>
    </Primitive.Portal>
  )
);
DialogContent.displayName = 'DialogContent';

export const DialogHeader = ({className, ...props}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element => (
  <div className={cn('mb-2 grid gap-1 text-left', className)} {...props} />
);

export const DialogFooter = ({className, ...props}: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element => (
  <div className={cn('mt-3 flex justify-end gap-2', className)} {...props} />
);

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof Primitive.Title>,
  React.ComponentPropsWithoutRef<typeof Primitive.Title>
>(({className, ...props}, ref) => (
  <Primitive.Title ref={ref} className={cn('text-lg font-semibold', className)} {...props} />
));
DialogTitle.displayName = 'DialogTitle';

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof Primitive.Description>,
  React.ComponentPropsWithoutRef<typeof Primitive.Description>
>(({className, ...props}, ref) => (
  <Primitive.Description
    ref={ref}
    className={cn('text-sm text-[var(--muted-foreground)]', className)}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';
