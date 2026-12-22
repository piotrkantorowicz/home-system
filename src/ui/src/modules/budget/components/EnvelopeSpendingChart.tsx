import { Banner, Card, CardContent, Skeleton } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { useTranslation } from 'react-i18next';

import { useSummariesQuery } from '../api/queries';
import { formatMonth, shiftMonth } from '../lib/dates';
import { minorToDecimal } from '../lib/money';
import { spendingByEnvelope } from '../lib/spending';

import type { SummaryScope } from '../api/queries';

const MONTHS = 6;
const SERIES = ['bg-series-1', 'bg-series-2', 'bg-series-3'];
const OTHER = 'bg-muted-foreground/40';
// The series fills are pale; this outline is what keeps bars and swatches at 3:1 against the card.
const OUTLINE = 'border border-muted-foreground';

export interface EnvelopeSpendingChartProps {
  /** Last and highlighted month of the range, `YYYY-MM`. */
  month: string;
  scope: SummaryScope;
  owner: string | null;
}

/** Stacked bars of spending per envelope over six months, with a table for screen readers. */
export function EnvelopeSpendingChart({ month, scope, owner }: EnvelopeSpendingChartProps) {
  const { t, i18n } = useTranslation('budget');
  const { money } = useFormat();
  const months = Array.from({ length: MONTHS }, (_, i) => shiftMonth(month, i - MONTHS + 1));
  const query = useSummariesQuery(months, scope, owner);
  const data = spendingByEnvelope(query.data);
  const minor = (n: bigint) => money(minorToDecimal(Number(n)));
  const shortMonth = new Intl.DateTimeFormat(i18n.language, { month: 'short', timeZone: 'UTC' });
  const series = [
    ...data.top.map((e, i) => ({ key: e.accountId, name: e.name, color: SERIES[i] })),
    ...(data.hasOther ? [{ key: 'other', name: t('spending_other'), color: OTHER }] : []),
  ];
  const amountsOf = (m: (typeof data.months)[number]) =>
    data.hasOther ? [...m.amounts, m.other] : m.amounts;

  return (
    <section aria-labelledby="spending-title" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="spending-title" className="text-section font-semibold">
          {t('spending_by_envelope')}
        </h2>
        <p className="text-text-2 text-meta">
          {t('spending_range', { month: formatMonth(month, i18n.language) })}
        </p>
      </div>
      {query.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : query.isError ? (
        <Banner variant="error" onRetry={query.refetch} retryLabel={t('retry')}>
          {t('load_error')}
        </Banner>
      ) : data.max === 0n ? (
        <p className="text-text-2 text-sm">{t('spending_empty')}</p>
      ) : (
        <Card>
          <CardContent className="space-y-4 pt-6">
            <ul aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1">
              {series.map((s) => (
                <li key={s.key} className="text-meta flex items-center gap-1.5">
                  <span className={cn('size-3 rounded-sm', OUTLINE, s.color)} />
                  {s.name}
                </li>
              ))}
            </ul>
            <div aria-hidden="true" className="flex gap-2 sm:gap-5">
              {data.months.map((m) => (
                <div key={m.month} data-testid={`spending-${m.month}`} className="min-w-0 flex-1">
                  <div className="flex h-40 flex-col-reverse items-center gap-0.5">
                    {amountsOf(m).map((amount, i) => {
                      const s = series[i];
                      return s && amount > 0n ? (
                        <span
                          key={s.key}
                          className={cn('w-full max-w-14 rounded-sm', OUTLINE, s.color)}
                          style={{
                            height: `${String(Number((amount * 1000n) / data.max) / 10)}%`,
                          }}
                        />
                      ) : null;
                    })}
                  </div>
                  <p className="text-meta mt-1 text-center">
                    <span
                      className={cn(
                        'inline-block rounded-full border px-2',
                        m.month === month
                          ? 'border-muted-foreground bg-tint font-bold'
                          : 'text-text-2 border-transparent',
                      )}
                    >
                      {shortMonth.format(new Date(`${m.month}-01T00:00:00Z`))}
                    </span>
                  </p>
                </div>
              ))}
            </div>
            <div className="sr-only">
              <table>
                <caption>{t('spending_by_envelope')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('month')}</th>
                    {series.map((s) => (
                      <th key={s.key} scope="col">
                        {s.name}
                      </th>
                    ))}
                    <th scope="col">{t('spending_total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">{formatMonth(m.month, i18n.language)}</th>
                      {amountsOf(m).map((amount, i) => (
                        <td key={series[i]?.key}>{minor(amount)}</td>
                      ))}
                      <td>{minor(m.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
