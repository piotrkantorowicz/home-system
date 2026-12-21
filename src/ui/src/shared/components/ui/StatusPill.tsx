import { cn } from '@shared/lib/utils';

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type StatusPillVariant = 'good' | 'over' | 'neutral';

export interface StatusPillProps {
  variant: StatusPillVariant;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}

const variantClass: Record<StatusPillVariant, string> = {
  good: 'bg-good-soft text-good',
  over: 'bg-over-soft text-over',
  neutral: 'border-border bg-secondary text-muted-foreground border',
};

export function StatusPill({ variant, icon: Icon, children, className }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1 rounded-sm px-2 text-xs font-semibold',
        variantClass[variant],
        className,
      )}
    >
      {Icon ? <Icon className="size-[13px]" strokeWidth={2.4} /> : null}
      {children}
    </span>
  );
}
