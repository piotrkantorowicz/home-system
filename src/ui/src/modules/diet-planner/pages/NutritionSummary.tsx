import { useGoals } from '@modules/diet-planner/api/hooks/useGoals';
import { useNutritionSummary } from '@modules/diet-planner/api/hooks/useMeals';
import { MacroKcalCard } from '@modules/diet-planner/components/MacroKcalCard';
import {
  buildNutritionRange,
  kcalSplit,
  rangeDates,
} from '@modules/diet-planner/utils/nutritionRange';
import { iso } from '@modules/diet-planner/utils/weekHistory';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Card,
  DailyBars,
  EmptyState,
  MetricTile,
  PageContainer,
  PageHeader,
  Pagination,
  SegmentedControl,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type DailyBar,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { usePreferences } from '@shared/hooks/usePreferences';
import { goalStatus } from '@shared/lib/format';
import { CalendarX } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

type Range = '7' | '30' | '90';

/** Daily totals show unpaginated up to a month; 90 days page through in month-sized chunks. */
const PAGE_SIZE = 31;

export default function NutritionSummary() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { prefs } = usePreferences();
  const [range, setRange] = useState<Range>('7');
  const [page, setPage] = useState(1);

  const today = iso(new Date());
  const dates = rangeDates(today, Number(range));
  const from = dates[0] ?? today;

  const summaryQuery = useNutritionSummary({ from, to: today });
  const goalsQuery = useGoals();
  const goals = goalsQuery.data;

  const target = goals?.dailyCalorieTarget ?? null;
  const proteinGoal = goals?.proteinGrams ?? null;
  const summary = buildNutritionRange(summaryQuery.data ?? [], dates, today, target);
  const compact = dates.length > 14;

  const proteinShort =
    proteinGoal !== null && summary.avgProtein !== null
      ? goalStatus(summary.avgProtein, proteinGoal, 'min')
      : null;
  const intake =
    target !== null && summary.avgCalories !== null
      ? goalStatus(summary.avgCalories, target, 'limit')
      : null;

  const bars: DailyBar[] = summary.days.map(({ date, row }, i) => {
    const d = new Date(`${date}T00:00:00`);
    const kcal = row ? Math.round(row.calories) : null;
    return {
      key: date,
      // Long ranges label only the first day of each week so 90 bars stay readable.
      label: !compact || i % 7 === 0 ? fmt.dayShort(d) : '',
      sublabel: '',
      value: kcal,
      // The unit is apart from the figure, so that seven bars fit on a phone without it.
      text: kcal === null ? '' : fmt.energy(kcal).slice(0, -prefs.energyUnit.length).trim(),
      unit: prefs.energyUnit,
      over: kcal !== null && goalStatus(kcal, target, 'limit').state === 'over',
      isToday: date === today,
      srText: `${fmt.dayShort(d)}: ${kcal === null ? t('dashboard.nothing_logged') : fmt.energy(kcal)}`,
    };
  });

  const split =
    summary.avgProtein !== null && summary.avgCarbs !== null && summary.avgFat !== null
      ? kcalSplit(summary.avgProtein, summary.avgCarbs, summary.avgFat)
      : null;
  const goalSplit = goals
    ? kcalSplit(goals.proteinGrams ?? 0, goals.carbsGrams ?? 0, goals.fatGrams ?? 0)
    : null;

  // Newest first; only days with a logged row.
  const rows = summary.days.filter((d) => d.row).reverse();
  const paged =
    rows.length > PAGE_SIZE ? rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : rows;
  const g = (n: number | null) => `${fmt.grams(n)} g`;
  const int = (n: number) => fmt.grams(Math.round(n));
  /** Stops an amount from breaking apart where a narrow tile wraps its hint. */
  const whole = (amount: string) => amount.replaceAll(' ', '\u00a0');
  const statusText = (calories: number) => {
    // Rounded like the bars and the over count, so that a row cannot disagree with them.
    const status = goalStatus(Math.round(calories), target, 'limit');
    if (status.state === 'none') return null;
    if (status.state === 'onTarget') return t('nutrition_page.status_on_target');
    return t(`nutrition_page.status_${status.state}`, {
      amount: fmt.energy(Math.abs(status.diff)),
    });
  };

  // A hint is `null` when there is a goal but no full day to hold against it.
  const intakeHint = (() => {
    if (target === null) return t('nutrition_page.no_goal');
    if (intake === null) return null;
    if (intake.state === 'onTarget')
      return t('nutrition_page.on_target', { target: whole(fmt.energy(target)) });
    return t(`nutrition_page.intake_${intake.state === 'over' ? 'over' : 'under'}`, {
      amount: whole(fmt.energy(Math.abs(intake.diff))),
      target: whole(fmt.energy(target)),
    });
  })();
  const proteinHint = (() => {
    if (proteinGoal === null) return t('nutrition_page.no_goal');
    if (proteinShort === null) return null;
    if (proteinShort.state !== 'short')
      return t('nutrition_page.protein_met', { goal: whole(g(proteinGoal)) });
    return t('nutrition_page.protein_short', {
      amount: whole(g(Math.abs(proteinShort.diff))),
      goal: whole(g(proteinGoal)),
    });
  })();
  const overHint = (() => {
    if (target === null) return t('nutrition_page.no_goal');
    if (summary.fullDays === 0) return null;
    if (summary.avgOver === null) {
      // Today's bar and row can be marked over while the count, which leaves today out, is 0.
      const todayKcal = summary.days.find((d) => d.date === today)?.row?.calories;
      const todayOver =
        todayKcal !== undefined &&
        goalStatus(Math.round(todayKcal), target, 'limit').state === 'over';
      return t(`nutrition_page.${todayOver ? 'none_over_without_today' : 'none_over'}`);
    }
    return t('nutrition_page.over_each', { amount: whole(fmt.energy(summary.avgOver)) });
  })();

  return (
    <PageContainer>
      <PageHeader
        title={t('nutrition_page.title')}
        subtitle={t('nutrition_page.subtitle')}
        actions={
          <SegmentedControl
            label={t('nutrition_page.range_label')}
            value={range}
            onChange={(r) => {
              setRange(r);
              setPage(1);
            }}
            options={[
              { value: '7', label: t('nutrition_page.range_7') },
              { value: '30', label: t('nutrition_page.range_30') },
              { value: '90', label: t('nutrition_page.range_90') },
            ]}
          />
        }
      />

      {loadFailed(summaryQuery) || loadFailed(goalsQuery) ? (
        <LoadError queries={[summaryQuery, goalsQuery]} />
      ) : summaryQuery.isPending || goalsQuery.isPending ? (
        <Skeleton className="h-420px rounded-22px w-full" />
      ) : summary.loggedCount === 0 ? (
        <EmptyState
          icon={CalendarX}
          title={t('nutrition_page.no_data')}
          description={t('nutrition_page.no_data_desc')}
        />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MetricTile
              className="bg-card"
              label={t('nutrition_page.avg_intake')}
              value={summary.avgCalories === null ? '—' : fmt.energy(summary.avgCalories)}
              {...(intakeHint === null ? {} : { hint: intakeHint })}
            />
            <MetricTile
              className="bg-card"
              label={t('nutrition_page.avg_protein')}
              value={summary.avgProtein === null ? '—' : g(summary.avgProtein)}
              {...(proteinHint === null ? {} : { hint: proteinHint })}
            />
            <MetricTile
              className="bg-card"
              label={t('nutrition_page.days_logged')}
              value={t('nutrition_page.logged_of', {
                logged: summary.loggedCount,
                total: dates.length,
              })}
              hint={t('nutrition_page.averages_note', { count: summary.fullDays })}
            />
            <MetricTile
              className="bg-card"
              label={t('nutrition_page.over_days')}
              value={target === null || summary.fullDays === 0 ? '—' : String(summary.overDays)}
              {...(overHint === null ? {} : { hint: overHint })}
            />
          </div>

          <Card className="flex flex-col gap-4 p-4 sm:p-6">
            <div className="text-15px font-bold">{t('nutrition_page.intake_vs_target')}</div>
            <DailyBars
              days={bars}
              target={target}
              {...(target === null
                ? {}
                : {
                    targetLabel: t('dashboard.hero_target_amount', { amount: fmt.energy(target) }),
                  })}
              ariaLabel={t('nutrition_page.intake_vs_target')}
              overLabel={t('dashboard.week_over_marker')}
              missingText="—"
              compact={compact}
            />
          </Card>

          <MacroKcalCard actual={split} goal={goalSplit} hideSentence={summary.fullDays === 0} />

          {/* Seven columns need about 48rem; below that each day is a two-line list item. */}
          <Card className="@container p-0">
            <div className="hidden @3xl:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('nutrition_page.date')}</TableHead>
                    <TableHead className="text-right">{prefs.energyUnit}</TableHead>
                    <TableHead>{t('nutrition_page.vs_target')}</TableHead>
                    <TableHead className="text-right">{t('nutrition_summary.protein')}</TableHead>
                    <TableHead className="text-right">{t('nutrition_summary.carbs')}</TableHead>
                    <TableHead className="text-right">{t('nutrition_summary.fat')}</TableHead>
                    <TableHead className="text-right">{t('nutrition_summary.fiber')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paged.map(({ date, row }) => {
                    if (!row) return null;
                    return (
                      <TableRow key={date} data-date={date} className="h-11">
                        <TableCell className="py-0 font-semibold whitespace-nowrap">
                          {fmt.dayShort(new Date(`${date}T00:00:00`))}
                        </TableCell>
                        <TableCell className="tnum py-0 text-right font-semibold whitespace-nowrap">
                          {fmt.energy(row.calories)}
                        </TableCell>
                        <TableCell className="text-text-2 py-0 whitespace-nowrap">
                          {statusText(row.calories) ?? '—'}
                        </TableCell>
                        <TableCell className="tnum text-text-2 py-0 text-right">
                          {int(row.protein)}
                        </TableCell>
                        <TableCell className="tnum text-text-2 py-0 text-right">
                          {int(row.carbs)}
                        </TableCell>
                        <TableCell className="tnum text-text-2 py-0 text-right">
                          {int(row.fat)}
                        </TableCell>
                        <TableCell className="tnum text-text-2 py-0 text-right">
                          {int(row.fiber)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <ul aria-label={t('nutrition_page.daily_breakdown')} className="divide-y @3xl:hidden">
              {paged.map(({ date, row }) => {
                if (!row) return null;
                const macros = [
                  { key: 'protein', value: row.protein },
                  { key: 'carbs', value: row.carbs },
                  { key: 'fat', value: row.fat },
                  { key: 'fiber', value: row.fiber },
                ] as const;
                return (
                  <li key={date} className="flex flex-col gap-1 px-4 py-2.5">
                    <div className="text-body flex justify-between gap-3 font-semibold whitespace-nowrap">
                      <span>{fmt.dayShort(new Date(`${date}T00:00:00`))}</span>
                      <span className="tnum">{fmt.energy(row.calories)}</span>
                    </div>
                    <div className="text-text-2 text-label flex flex-wrap justify-between gap-x-3">
                      <span className="tnum flex gap-2 whitespace-nowrap">
                        {macros.map(({ key, value }) => (
                          <span key={key}>
                            <span aria-hidden="true">{t(`nutrition_page.abbr_${key}`)}</span>
                            <span className="sr-only">{t(`nutrition_summary.${key}`)}</span>{' '}
                            {int(value)}
                          </span>
                        ))}
                      </span>
                      {target === null ? null : (
                        <span className="whitespace-nowrap">{statusText(row.calories)}</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
          {rows.length > PAGE_SIZE ? (
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              totalCount={rows.length}
              onPageChange={setPage}
              onPageSizeChange={() => undefined}
              pageSizeOptions={[PAGE_SIZE]}
            />
          ) : null}
        </div>
      )}
    </PageContainer>
  );
}
