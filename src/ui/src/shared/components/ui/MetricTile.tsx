import { cn } from '@shared/lib/utils';

import { Skeleton } from './Skeleton';

import type { ReactNode } from 'react';

type MetricTileAccent = 'default' | 'good' | 'fat' | 'primary';

export interface MetricTileProps {
  label: string;
  value: ReactNode;
  /** Small trailing line — a unit ("kcal") or a Polish sub-label. */
  hint?: string;
  accent?: MetricTileAccent;
  /** `card` is for a plain tile that stands on the page background, not inside a card. */
  surface?: 'secondary' | 'card';
  loading?: boolean;
  className?: string;
}

const accentValueClass: Record<MetricTileAccent, string> = {
  default: 'text-foreground',
  good: 'text-good',
  fat: 'text-over',
  primary: 'text-highlight-ink',
};

/** `primary` is the hero tile: the one figure per view that gets the highlight fill. */
const accentTileClass: Record<MetricTileAccent, string> = {
  default: 'border-border bg-secondary border',
  good: 'bg-good-soft',
  fat: 'bg-over-soft',
  primary: 'bg-highlight text-highlight-ink',
};

export function MetricTile({
  label,
  value,
  hint,
  accent = 'default',
  surface = 'secondary',
  loading = false,
  className,
}: MetricTileProps) {
  return (
    <div
      className={cn(
        'rounded-lg p-4',
        accentTileClass[accent],
        accent === 'default' && surface === 'card' && 'bg-card',
        className,
      )}
    >
      <div
        className={cn(
          'text-label tracking-0-05em font-semibold uppercase',
          accent === 'primary' ? 'opacity-75' : 'text-muted-foreground',
        )}
      >
        {label}
      </div>
      {loading ? (
        <Skeleton className="mt-1 h-5 w-16" />
      ) : (
        <div className={cn('numeral text-section mt-1 font-semibold', accentValueClass[accent])}>
          {value}
        </div>
      )}
      {hint ? (
        <div
          className={cn(
            'text-label',
            accent === 'primary' ? 'opacity-75' : 'text-muted-foreground',
          )}
        >
          {hint}
        </div>
      ) : null}
    </div>
  );
}
