import { cn } from '@shared/lib/utils';

export interface DailyBar {
  /** Stable key, usually the ISO date. */
  key: string;
  /** Weekday label. */
  label: string;
  /** Date label under the weekday. */
  sublabel: string;
  /** `null` = nothing logged (distinct from a logged `0`). */
  value: number | null;
  /** Pre-formatted figure shown above the bar. */
  text: string;
  /** Trails the figure, and is left out where the chart is too narrow for it. */
  unit?: string;
  over?: boolean;
  isToday?: boolean;
  /** Full text equivalent for screen readers. */
  srText: string;
}

export interface DailyBarsProps {
  days: DailyBar[];
  /** Draws a dashed target line when set. */
  target?: number | null;
  targetLabel?: string;
  overLabel: string;
  missingText: string;
  ariaLabel: string;
  /** Long ranges (30/90 days): no figure above each bar and a tighter gap; blank labels stay blank. */
  compact?: boolean;
  /**
   * Bar colour family; `water` for hydration, `series` for chart-series bars with a highlighted
   * today and filled empty days. The series fills are too pale to see on their own, so logged
   * bars carry an outline (heavier for today). Over-target days always use the destructive colour.
   */
  tone?: 'primary' | 'water' | 'series';
  className?: string;
}

const PLOT_H = 120;
const LABEL_H = 18;

/** Labelled daily bars with a target line and a highlighted today. Visuals are `aria-hidden`; the list is the accessible equivalent. */
export function DailyBars({
  days,
  target = null,
  targetLabel,
  overLabel,
  missingText,
  ariaLabel,
  compact = false,
  tone = 'primary',
  className,
}: DailyBarsProps) {
  const scaleMax = Math.max(target ?? 0, ...days.map((d) => d.value ?? 0), 1);
  const px = (v: number) => (v / scaleMax) * PLOT_H;
  const series = tone === 'series';
  const fill = (day: DailyBar) => {
    if (day.value === null) return series ? 'var(--color-series-4)' : 'transparent';
    if (day.over) return 'var(--color-destructive)';
    if (series) return day.isToday ? 'var(--color-highlight)' : 'var(--color-series-1)';
    return day.isToday
      ? `var(--color-${tone})`
      : `color-mix(in oklab, var(--color-${tone}) 32%, transparent)`;
  };

  return (
    <figure className={cn('m-0 min-w-0', className)} aria-label={ariaLabel}>
      <div
        aria-hidden="true"
        className="@container relative border-b"
        style={{ height: PLOT_H + LABEL_H }}
      >
        {target !== null && (
          <div
            data-testid="target-line"
            className="border-text-2 absolute inset-x-0 border-t border-dashed"
            style={{ bottom: px(target) }}
          />
        )}
        <div
          className={cn(
            'relative flex h-full items-end',
            compact ? 'gap-px' : 'gap-1.5 sm:gap-2.5',
          )}
        >
          {days.map((day) => (
            <div key={day.key} className="flex min-w-0 flex-1 flex-col items-center justify-end">
              <span
                className={cn(
                  compact && 'hidden',
                  'numeral text-11px mb-0.5 leading-none whitespace-nowrap',
                  day.over && 'text-destructive font-bold',
                  day.value === null && 'text-text-3',
                )}
              >
                {day.value === null ? missingText : `${day.over ? '▲ ' : ''}${day.text}`}
                {day.value !== null && day.unit ? (
                  <span className="hidden @xl:inline"> {day.unit}</span>
                ) : null}
              </span>
              <div
                className={cn(
                  'w-full rounded-t-md',
                  !compact && 'max-w-[46px]',
                  day.value === null && !series && 'border-border-strong border border-dashed',
                  series &&
                    day.value !== null &&
                    (day.isToday ? 'border-foreground border-2' : 'border-muted-foreground border'),
                )}
                style={{
                  height: day.value === null ? 2 : Math.max(2, px(day.value)),
                  background: fill(day),
                }}
              />
            </div>
          ))}
        </div>
      </div>
      <div
        aria-hidden="true"
        className={cn('mt-1.5 flex', compact ? 'gap-px' : 'gap-1.5 sm:gap-2.5')}
      >
        {days.map((day) => (
          <div key={day.key} className="min-w-0 flex-1 text-center">
            <div
              className={cn(
                'text-xs',
                day.isToday ? 'text-foreground font-bold' : 'text-muted-foreground',
              )}
            >
              {day.label}
            </div>
            <div
              className={cn(
                'text-text-2 text-11px',
                compact && 'flex justify-center whitespace-nowrap',
              )}
            >
              {day.sublabel}
            </div>
          </div>
        ))}
      </div>
      {targetLabel && target !== null && (
        <p aria-hidden="true" className="text-text-2 mt-2 flex items-center gap-2 text-xs">
          <span className="border-text-2 w-5 border-t border-dashed" />
          {targetLabel}
        </p>
      )}
      <ul className="sr-only">
        {days.map((day) => (
          <li key={day.key}>
            {day.srText}
            {day.over ? ` (${overLabel})` : ''}
          </li>
        ))}
      </ul>
    </figure>
  );
}
