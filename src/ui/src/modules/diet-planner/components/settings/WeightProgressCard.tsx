import { computeWeightProgress } from '@modules/diet-planner/utils/computeWeightProgress';
import { normalizeWeight } from '@modules/diet-planner/utils/normalizeWeight';
import { Card, CardContent } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { WeightEntryDto } from '@modules/diet-planner/api/hooks/useWeightEntries';

export interface WeightProgressCardProps {
  entries: WeightEntryDto[];
  targetWeightKg: number | string | null | undefined;
  /** First day of the plan, `YYYY-MM-DD`. */
  planStartDate?: string | null | undefined;
}

export function WeightProgressCard({
  entries,
  targetWeightKg,
  planStartDate,
}: WeightProgressCardProps) {
  const { t } = useTranslation();
  const fmt = useFormat();

  if (targetWeightKg === null || targetWeightKg === undefined || entries.length === 0) {
    return null;
  }

  const sorted = entries.toSorted((a, b) => a.date.localeCompare(b.date));
  // The weight at the plan start is the last one logged by that day, or the first one after it.
  const startEntry =
    (planStartDate ? sorted.findLast((e) => e.date <= planStartDate) : undefined) ?? sorted[0];
  const last = sorted[sorted.length - 1];
  if (!startEntry || !last) return null;

  const start = normalizeWeight(startEntry.weightKg);
  const current = normalizeWeight(last.weightKg);
  const target = normalizeWeight(targetWeightKg);

  const { kgRemaining, percentComplete, direction, closerToTarget } = computeWeightProgress({
    start,
    current,
    target,
  });

  // Green means nearer to the target than at the plan start, whichever way that is.
  const directionColor =
    direction === 'maintaining'
      ? 'text-muted-foreground'
      : closerToTarget
        ? 'text-good'
        : 'text-over';

  const DirectionIcon =
    direction === 'losing' ? ArrowDown : direction === 'gaining' ? ArrowUp : Minus;

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-muted-foreground text-sm">
            {t('weightHistory.progress.current', 'Current weight')}
          </p>
          <p className="text-3xl font-bold">{fmt.weight(current)}</p>
          <p className={`mt-1 flex items-center gap-1 text-sm font-medium ${directionColor}`}>
            <DirectionIcon className="h-4 w-4" />
            {t(`weightHistory.progress.direction.${direction}`, direction)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-muted-foreground text-sm">
            {t('weightHistory.progress.remaining', 'To target')}
          </p>
          <p className="text-2xl font-semibold">{fmt.weight(kgRemaining)}</p>
          <div className="mt-2 w-40 sm:w-56">
            <div className="bg-track h-2 overflow-hidden rounded-full">
              <div
                className="bg-primary h-full transition-all"
                style={{ width: `${String(percentComplete)}%` }}
                data-testid="progress-fill"
              />
            </div>
            <p className="text-muted-foreground mt-1 text-xs">
              {fmt.number(percentComplete)}% {t('weightHistory.progress.complete', 'complete')}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
