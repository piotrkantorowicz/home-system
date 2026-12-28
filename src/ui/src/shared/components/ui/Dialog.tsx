import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useReturnFocus } from '@shared/hooks/useReturnFocus';
import {
  CloseWithoutAskingContext,
  UnsavedScopeContext,
  useUnsavedIn,
} from '@shared/hooks/useUnsavedInput';
import { closeAgreed, registerLayer } from '@shared/lib/leaveGuard';
import { cn } from '@shared/lib/utils';
import { X } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from './Button';

import type * as React from 'react';

export interface DialogProps extends React.ComponentProps<typeof DialogPrimitive.Root> {
  /**
   * The dialog holds input that closing would lose, so closing asks first. A form rendered inside the dialog can say so
   * itself, with `useUnsavedInput`. Closing through `onOpenChange` asks, so a Cancel button is a `DialogClose`. A button
   * inside the dialog that must close without the question uses `useCloseWithoutAsking`, not the parent's `onClose`.
   */
  unsaved?: boolean;
  /** Only for the question that asks about unsaved input. */
  isQuestion?: boolean;
}

/** The browser's Back closes it like Escape does. */
function Dialog({
  unsaved = false,
  isQuestion = false,
  onOpenChange,
  children,
  ...props
}: DialogProps) {
  const [scope] = useState(() => new Set<string>());
  const [asking, setAsking] = useState(false);
  const isOpen = props.open === true;
  useUnsavedIn(scope, unsaved && isOpen);

  function handleOpenChange(open: boolean) {
    if (!open && scope.size > 0) setAsking(true);
    else onOpenChange?.(open);
  }
  function closeWithoutAsking() {
    closeAgreed(scope, () => onOpenChange?.(false));
  }
  const close = useEffectEvent(() => {
    handleOpenChange(false);
  });
  useEffect(() => {
    if (!isOpen) return;
    return registerLayer({
      close: () => {
        close();
      },
      unsaved: scope,
      isQuestion,
    });
  }, [isOpen, isQuestion, scope]);

  return (
    <UnsavedScopeContext value={scope}>
      <CloseWithoutAskingContext value={closeWithoutAsking}>
        <DialogPrimitive.Root {...props} onOpenChange={handleOpenChange}>
          {children}
        </DialogPrimitive.Root>
      </CloseWithoutAskingContext>
      {asking && isOpen && (
        <DiscardChangesDialog
          onKeep={() => {
            setAsking(false);
          }}
          onDiscard={() => {
            setAsking(false);
            closeWithoutAsking();
          }}
        />
      )}
    </UnsavedScopeContext>
  );
}

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

function DialogOverlay({
  ref,
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      className={cn(
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/60 backdrop-blur-sm',
        className,
      )}
      {...props}
    />
  );
}

interface DialogContentProps extends React.ComponentProps<typeof DialogPrimitive.Content> {
  /** Gets the focus on close when the element that opened the dialog is no longer in the page. */
  fallbackFocus?: React.RefObject<HTMLElement | null>;
}

function DialogContent({
  ref,
  className,
  children,
  style,
  'aria-describedby': ariaDescribedBy,
  onEscapeKeyDown,
  onCloseAutoFocus,
  fallbackFocus,
  ...props
}: DialogContentProps) {
  const { t } = useTranslation();
  const { remember, returnFocus } = useReturnFocus(onCloseAutoFocus, fallbackFocus);
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        aria-describedby={ariaDescribedBy}
        className={cn(
          'bg-card text-card-foreground border-border data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] fixed top-1/2 left-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border p-6 shadow-2xl duration-300',
          className,
        )}
        style={style}
        onEscapeKeyDown={(e) => {
          onEscapeKeyDown?.(e);
          // Escape closes an open suggestion list first, and the dialog only after that.
          if (
            e.target instanceof Element &&
            e.target.matches('[role=combobox][aria-expanded=true]')
          )
            e.preventDefault();
        }}
        {...props}
        onCloseAutoFocus={returnFocus}
      >
        {remember}
        {children}
        <DialogPrimitive.Close className="ring-offset-background hover:bg-accent focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground touch-target absolute top-4 right-4 rounded-lg p-1 opacity-70 transition-all duration-200 hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-none disabled:pointer-events-none">
          <X className="h-4 w-4" />
          <span className="sr-only">{t('common.close')}</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex flex-col space-y-2 text-center sm:text-left', className)} {...props} />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn('flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end', className)}
    {...props}
  />
);
DialogFooter.displayName = 'DialogFooter';

function DialogTitle({
  ref,
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn('text-lg leading-none font-semibold tracking-tight', className)}
      {...props}
    />
  );
}

function DialogDescription({
  ref,
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn('text-muted-foreground text-body', className)}
      {...props}
    />
  );
}

interface DiscardChangesDialogProps {
  onKeep: () => void;
  onDiscard: () => void;
}

/** Rendered only while the question is open. */
function DiscardChangesDialog({ onKeep, onDiscard }: DiscardChangesDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog
      open
      isQuestion
      onOpenChange={(open) => {
        if (!open) onKeep();
      }}
    >
      <DialogContent role="alertdialog" className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('common.unsaved.title')}</DialogTitle>
          <DialogDescription>{t('common.unsaved.body')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onKeep}>
            {t('common.unsaved.keep')}
          </Button>
          <Button type="button" variant="destructive" onClick={onDiscard}>
            {t('common.unsaved.discard')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export {
  Dialog,
  DiscardChangesDialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
