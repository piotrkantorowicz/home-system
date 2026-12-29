import { cn } from '@shared/lib/utils';

import { FieldLabelContext, FieldMessageContext } from './fieldMessage';

import type { ReactNode } from 'react';

export interface FieldProps {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  labelClassName?: string | undefined;
  className?: string | undefined;
  children: ReactNode;
}

/**
 * Label + control + error/hint line. One vertical rhythm for every form in the
 * app. Pair with the token `Input` / `Select` / `Textarea` primitives: the one with
 * the same `id` is described by the error or hint line.
 */
export function Field({ id, label, error, hint, labelClassName, className, children }: FieldProps) {
  const messageId = error ? `${id}-error` : hint ? `${id}-hint` : null;

  return (
    <div className={className}>
      <label
        htmlFor={id}
        className={cn(
          'text-label mb-1 block font-semibold',
          error ? 'text-destructive' : (labelClassName ?? 'text-text-2'),
        )}
      >
        {label}
      </label>
      <FieldMessageContext value={messageId === null ? null : { controlId: id, messageId }}>
        <FieldLabelContext value={{ controlId: id, label }}>{children}</FieldLabelContext>
      </FieldMessageContext>
      {/* The keys keep them apart: an alert made out of the hint's element may stay silent. */}
      {error ? (
        <p key="error" id={`${id}-error`} role="alert" className="text-destructive text-label mt-1">
          {error}
        </p>
      ) : hint ? (
        <p key="hint" id={`${id}-hint`} className="text-muted-foreground text-label mt-1">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
