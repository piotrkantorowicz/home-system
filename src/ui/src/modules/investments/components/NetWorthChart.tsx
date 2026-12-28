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
  // Whole thousands say nothing about small totals, so those are written out.
  const inThousands = data.some((d) => Math.abs(d.total) >= 10_000);
  // No contributions anywhere → no invested series.
  const hasInvested = points.some((p) => !!p.invested);

  return (
    <figure aria-label={t('history_chart')} className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 12, fill: 'var(--color-muted-foreground)' }}
            stroke="var(--color-border)"
          />
          <YAxis
            width={64}
            tickFormatter={(v: number) =>
              inThousands ? `${number(v / 1000, { max: 1 })}k` : number(v)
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
    </figure>
  );
}
