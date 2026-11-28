'use client';
import * as React from 'react';
import * as Primitive from '@radix-ui/react-alert-dialog';
import {cn} from '@/lib/cn';

export const AlertDialog = Primitive.Root;
export const AlertDialogTrigger = Primitive.Trigger;
export const AlertDialogPortal = Primitive.Portal;
export const AlertDialogAction = Primitive.Action;
export const AlertDialogCancel = Primitive.Cancel;

export const AlertDialogOverlay = React.forwardRef<
  React.ElementRef<typeof Primitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof Primitive.Overlay>
>(({className, ...props}, ref) => (
  <Primitive.Overlay
    ref={ref}
    className={cn('fixed inset-0 z-[1300] bg-black/55 backdrop-blur-sm', className)}
    {...props}
  />
));
AlertDialogOverlay.displayName = 'AlertDialogOverlay';

export const AlertDialogContent = React.forwardRef<
  React.ElementRef<typeof Primitive.Content>,
  React.ComponentPropsWithoutRef<typeof Primitive.Content>
>(({className, ...props}, ref) => (
  <AlertDialogPortal>
    <AlertDialogOverlay />
    <Primitive.Content
      ref={ref}
      className={cn(
        'fixed top-1/2 left-1/2 z-[1300] w-[min(calc(100vw-2rem),32rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-2xl outline-none',
        className
      )}
      {...props}
    />
  </AlertDialogPortal>
));
AlertDialogContent.displayName = 'AlertDialogContent';

export const AlertDialogTitle = React.forwardRef<
  React.ElementRef<typeof Primitive.Title>,
  React.ComponentPropsWithoutRef<typeof Primitive.Title>
>(({className, ...props}, ref) => (
  <Primitive.Title ref={ref} className={cn('text-lg font-semibold', className)} {...props} />
));
AlertDialogTitle.displayName = 'AlertDialogTitle';

export const AlertDialogDescription = React.forwardRef<
  React.ElementRef<typeof Primitive.Description>,
  React.ComponentPropsWithoutRef<typeof Primitive.Description>
>(({className, ...props}, ref) => (
  <Primitive.Description
    ref={ref}
    className={cn('mt-2 text-sm leading-6 text-[var(--muted-foreground)]', className)}
    {...props}
  />
));
AlertDialogDescription.displayName = 'AlertDialogDescription';
