import { useFormat } from '@shared/hooks/useFormat';
import { useTranslation } from 'react-i18next';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { fitScale } from '../lib/chartScale';

import type { HistoryPoint } from '../lib/netWorth';

export interface NetWorthChartProps {
  points: readonly HistoryPoint[];
}

/** Month-end net worth in PLN. Incomplete points are drawn but marked in the tooltip. */
export function NetWorthChart({ points }: NetWorthChartProps) {
  const { t } = useTranslation('investments');
  const { money, number, monthName, monthYearShort } = useFormat();
  // Past a year the month names repeat, so they carry the year.
  const data = points.map((p) => ({
    label: points.length > 13 ? monthYearShort(p.date) : monthName(p.date, 'short'),
    total: Number(p.total),
    invested: p.invested ? Number(p.invested) : null,
    point: p,
  }));
  const invested = data.flatMap((d) => d.invested ?? []);
  // No contributions anywhere → no invested series.
  const hasInvested = invested.length > 0;
  const scale = fitScale([...data.map((d) => d.total), ...invested]);
  // Thousands say nothing about small totals or a narrow range, so those are written out.
  const inThousands = scale.step >= 100 && Math.max(-scale.min, scale.max) >= 10_000;
  // Half the width of an end label: "Oct" or "paź 2026".
  const edge = points.length > 13 ? 28 : 12;
  const cutAtZero = scale.min > 0 || scale.max < 0;

  return (
    <figure aria-label={t('history_chart')}>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
            <XAxis
              dataKey="label"
              // Every nth month, as many as fit, counted back from the latest.
              interval="equidistantPreserveEnd"
              minTickGap={8}
              // Room for half a label at both ends: without it an end label is pushed inwards, and
              // its distance to the next one differs from the others.
              padding={{ left: edge, right: edge }}
              tick={{ fontSize: 12, fill: 'var(--color-muted-foreground)' }}
              stroke="var(--color-border)"
            />
            <YAxis
              width={64}
              domain={[scale.min, scale.max]}
              ticks={scale.ticks}
              interval={0}
              tickFormatter={(v: number) =>
                inThousands
                  ? `${number(v / 1000, { max: 2 })}k`
                  : number(v, { max: Number.isInteger(scale.step) ? 0 : 2 })
              }
              tick={{ fontSize: 12, fill: 'var(--color-muted-foreground)' }}
              stroke="var(--color-border)"
            />
            <Tooltip
              formatter={(
                _value,
                _name,
                item: { dataKey?: unknown; payload?: { point: HistoryPoint } },
              ) => {
                const point = item.payload?.point;
                if (!point) return '';
                if (item.dataKey === 'invested')
                  return point.invested ? money(point.invested, { currency: 'PLN' }) : '—';
                return `${money(point.total, { currency: 'PLN' })}${point.incomplete ? ` · ${t('incomplete_short')}` : ''}`;
              }}
            />
            {hasInvested && <Legend wrapperStyle={{ fontSize: 12 }} />}
            <Line
              type="monotone"
              dataKey="total"
              name={t('net_worth')}
              stroke="var(--color-primary)"
              strokeWidth={2}
              dot={false}
            />
            {hasInvested && (
              <Line
                type="monotone"
                dataKey="invested"
                name={t('invested')}
                stroke="var(--color-text-2)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {cutAtZero && (
        <figcaption className="text-text-2 text-label mt-1">{t('history_scale_note')}</figcaption>
      )}
    </figure>
  );
}
