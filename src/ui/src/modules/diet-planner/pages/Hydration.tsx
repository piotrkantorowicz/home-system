import { useDietReminderSettings } from '@modules/diet-planner/api/hooks/useDietReminderSettings';
import { useHydrationConfig, useWaterDays } from '@modules/diet-planner/api/hooks/useHydration';
import { useWaterActions } from '@modules/diet-planner/api/hooks/useWaterActions';
import { DEFAULT_GLASS_ML } from '@modules/diet-planner/components/GlassRow';
import { WaterCustomAmountPopover } from '@modules/diet-planner/components/WaterCustomAmountPopover';
import { buildWaterHistory, lastDates } from '@modules/diet-planner/utils/waterHistory';
import { iso } from '@modules/diet-planner/utils/weekHistory';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Banner,
  Button,
  Card,
  DailyBars,
  EmptyState,
  PageContainer,
  PageHeader,
  Select,
  Skeleton,
  type DailyBar,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { NO_VALUE } from '@shared/lib/format';
import { Droplet, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';

const SETTINGS_HREF = '/diet-planner/profile?section=hydration';

/** Quick amounts besides the glass, each with the vessel it stands for. */
const VESSELS = [
  { ml: 330, key: 'quick_can' },
  { ml: 500, key: 'quick_bottle' },
] as const;

export default function Hydration() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const today = iso(new Date());
  const dates = lastDates(today, 7);

  const configQuery = useHydrationConfig();
  const reminders = useDietReminderSettings();
  const week = useWaterDays(dates);
  // Only the days of the history below: any other date in the address means today.
  const [searchParams, setSearchParams] = useSearchParams();
  const dateParam = searchParams.get('date');
  const date = dateParam !== null && dates.includes(dateParam) ? dateParam : today;
  const isToday = date === today;
  const intakeQuery = week[dates.indexOf(date)];
  const { add, remove, pendingKeys } = useWaterActions(date);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // Cancelling swaps the confirm buttons for the trash button again, which takes the focus back.
  const [returnFocusId, setReturnFocusId] = useState<string | null>(null);
  const entriesHeading = useRef<HTMLHeadingElement>(null);

  const config = configQuery.data;
  const glassMl = config?.glassSizeMl ?? DEFAULT_GLASS_ML;
  const quick = [
    { ml: glassMl, key: 'quick_glass' } as const,
    ...VESSELS.filter(({ ml }) => ml !== glassMl),
  ];
  const goalMl =
    config?.dailyWaterTargetMl && config.dailyWaterTargetMl > 0 ? config.dailyWaterTargetMl : null;
  const intake = intakeQuery?.data;
  const totalMl = intake?.totalMl ?? 0;
  // Newest first.
  const entries = (intake?.entries ?? []).toSorted((a, b) =>
    b.timestamp.localeCompare(a.timestamp),
  );

  function dayLabel(day: string) {
    if (day === today) return t('hydration.today_title');
    return day === dates.at(-2) ? t('hydration.yesterday') : fmt.dayShort(day);
  }

  function chooseDay(day: string) {
    setConfirmDeleteId(null);
    setReturnFocusId(null);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (day === today) next.delete('date');
        else next.set('date', day);
        return next;
      },
      { replace: true },
    );
  }

  function confirmRemove(id: string, row: HTMLLIElement | null) {
    void remove(id).then((removed) => {
      if (!removed) return;
      // Read before the state change, which takes the confirm buttons away.
      const focused = document.activeElement;
      const focusGoesWithTheRow = focused === document.body || row?.contains(focused);
      // Another row may be asking to be confirmed by now.
      setConfirmDeleteId((current) => (current === id ? null : current));
      if (focusGoesWithTheRow) entriesHeading.current?.focus();
    });
  }

  const header = (
    <PageHeader
      title={t('hydration.title')}
      subtitle={fmt.dayShort(today)}
      actions={
        <Button asChild variant="outline" size="xl">
          <Link to={SETTINGS_HREF}>{t('hydration.water_settings')}</Link>
        </Button>
      }
    />
  );

  if (loadFailed(configQuery) || (intakeQuery && loadFailed(intakeQuery)))
    return (
      <PageContainer width="narrow">
        {header}
        {/* All the days: the history below would ask for its own Retry next. */}
        <LoadError queries={[configQuery, ...week]} />
      </PageContainer>
    );

  if (configQuery.isPending || !intakeQuery || intakeQuery.isPending)
    return (
      <PageContainer width="narrow">
        {header}
        <Skeleton className="h-420px rounded-22px w-full" />
      </PageContainer>
    );

  if (config?.trackWaterIntake === false)
    return (
      <PageContainer width="narrow">
        {header}
        <Banner variant="info">
          {t('hydration.tracking_off')}{' '}
          <Link to={SETTINGS_HREF} className="font-semibold underline">
            {t('hydration.water_settings')}
          </Link>
        </Banner>
      </PageContainer>
    );

  const history = buildWaterHistory(
    dates,
    week.map((q) => q.data?.totalMl ?? null),
    goalMl,
  );
  const waterText = (ml: number) => {
    const { amount, unit } = fmt.waterParts(ml);
    return `${amount} ${unit}`;
  };
  // Litres and ounces go without their unit when the goal line names it.
  const barText = (ml: number) => {
    const { amount, unit } = fmt.waterParts(ml);
    return goalMl === null || unit === 'ml' ? `${amount} ${unit}` : amount;
  };
  const bars: DailyBar[] = history.days.map((day) => {
    return {
      key: day.date,
      label: fmt.weekday(day.date),
      sublabel: fmt.dayMonth(day.date),
      value: day.totalMl,
      text: day.totalMl === null ? '' : barText(day.totalMl),
      isToday: day.isToday,
      srText: `${fmt.dayShort(day.date)}: ${day.totalMl === null ? t('hydration.nothing_logged') : fmt.volume(day.totalMl)}`,
    };
  });

  // "1.3 of 2.5 L": the first token gets the large type.
  const [amount = '', ...rest] =
    goalMl === null
      ? [fmt.volume(totalMl)]
      : fmt.waterProgress(totalMl, goalMl, t('dashboard.water_of')).split(' ');
  const toGoMl = goalMl === null ? 0 : Math.max(0, goalMl - totalMl);

  return (
    <PageContainer width="narrow">
      {header}
      <div className="flex flex-col gap-6">
        <Card className="flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-label font-semibold">{dayLabel(date)}</h2>
            <div className="w-40">
              <Select
                aria-label={t('hydration.choose_day')}
                value={date}
                onChange={(e) => {
                  chooseDay(e.target.value);
                }}
              >
                {dates.toReversed().map((day) => (
                  <option key={day} value={day}>
                    {dayLabel(day)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <p className="text-text-2 flex flex-wrap items-baseline gap-x-2 text-sm">
            <strong className="numeral text-foreground text-[44px] leading-none font-semibold">
              {amount}
            </strong>
            <span>{rest.join(' ')}</span>
          </p>
          {goalMl === null ? (
            <p className="text-text-2 text-sm">
              {t('hydration.no_goal')}{' '}
              <Link to={SETTINGS_HREF} className="text-primary font-semibold">
                {t('hydration.water_settings')}
              </Link>
            </p>
          ) : (
            <>
              <div
                role="progressbar"
                aria-label={t(isToday ? 'hydration.progress_aria' : 'hydration.progress_day_aria')}
                aria-valuemin={0}
                aria-valuemax={goalMl}
                aria-valuenow={Math.min(totalMl, goalMl)}
                className="bg-track h-2 overflow-hidden rounded-full"
              >
                <div
                  className="bg-water h-full rounded-full"
                  style={{ width: `${String(Math.min(100, (totalMl / goalMl) * 100))}%` }}
                />
              </div>
              <p className="text-sm font-semibold">
                {toGoMl > 0
                  ? t(isToday ? 'hydration.to_go' : 'hydration.below_goal', {
                      amount: waterText(toGoMl),
                    })
                  : t('hydration.goal_reached')}
              </p>
            </>
          )}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {quick.map(({ ml, key }) => (
              <Button
                key={ml}
                variant="outline"
                className="h-auto min-h-14 flex-col gap-0 py-2 aria-disabled:pointer-events-none aria-disabled:opacity-50"
                // Not `disabled`, which drops keyboard focus; a second press is ignored anyway.
                aria-disabled={pendingKeys.has(`add-${String(ml)}`)}
                onClick={() => {
                  add(ml);
                }}
              >
                <span className="numeral font-semibold">+{fmt.volume(ml)}</span>
                <span className="text-text-2 text-label font-normal">{t(`hydration.${key}`)}</span>
              </Button>
            ))}
            <WaterCustomAmountPopover
              presets={quick.map((q) => q.ml)}
              onAdd={add}
              triggerClassName="h-auto min-h-14 max-md:h-auto"
            />
          </div>

          <div className="flex items-baseline justify-between gap-3 pt-2">
            <h3 ref={entriesHeading} tabIndex={-1} className="text-label font-semibold">
              {t('hydration.entries_header')}
            </h3>
            <span className="text-text-2 text-label">
              {t('hydration.drinks_count', { count: entries.length })}
            </span>
          </div>
          {entries.length === 0 ? (
            <EmptyState
              icon={Droplet}
              title={t(isToday ? 'hydration.no_entries' : 'hydration.no_entries_day')}
              description={t(
                isToday ? 'hydration.no_entries_desc' : 'hydration.no_entries_day_desc',
              )}
            />
          ) : (
            <ul className="flex flex-col">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="border-border flex min-h-11 items-center gap-3 border-t first:border-t-0"
                >
                  <span className="text-muted-foreground tnum text-12px w-11 flex-none">
                    {/* The time it was logged. Added on a later day, it says nothing about the drink. */}
                    {iso(new Date(entry.timestamp)) === date ? fmt.time(entry.timestamp) : null}
                  </span>
                  {confirmDeleteId === entry.id ? (
                    <>
                      <span className="text-text-2 min-w-0 flex-1 truncate text-sm">
                        {t('hydration.remove_entry_confirm')}
                      </span>
                      <Button
                        size="xs"
                        variant="outline"
                        // REASON: it replaces the button that had focus, at the user's own request.
                        // eslint-disable-next-line jsx-a11y/no-autofocus
                        autoFocus
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setReturnFocusId(entry.id);
                        }}
                      >
                        {t('hydration.remove_entry_no')}
                      </Button>
                      <Button
                        size="xs"
                        variant="destructive"
                        className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
                        aria-disabled={pendingKeys.has(`remove-${entry.id}`)}
                        onClick={(event) => {
                          confirmRemove(entry.id, event.currentTarget.closest('li'));
                        }}
                      >
                        {t('hydration.remove_entry_yes')}
                      </Button>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                        {entry.note ?? t('hydration.entry_water')}
                      </span>
                      <span className="tnum text-sm font-semibold">
                        {fmt.volume(entry.amountMl)}
                      </span>
                      <button
                        type="button"
                        // REASON: gives focus back after a cancel; false on the first render.
                        // eslint-disable-next-line jsx-a11y/no-autofocus
                        autoFocus={returnFocusId === entry.id}
                        onClick={() => {
                          setReturnFocusId(null);
                          setConfirmDeleteId(entry.id);
                        }}
                        aria-label={t('hydration.delete_entry_aria')}
                        className="text-muted-foreground hover:text-destructive grid size-11 place-items-center rounded-md"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col gap-4 p-6">
          <h2 className="text-label font-semibold">{t('hydration.history_title')}</h2>
          {week.some(loadFailed) ? (
            <LoadError queries={week} title={t('hydration.history_title')} />
          ) : week.some((q) => q.isPending) ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <>
              <DailyBars
                tone="water"
                days={bars}
                target={goalMl}
                {...(goalMl === null
                  ? {}
                  : { targetLabel: t('hydration.goal_line', { amount: waterText(goalMl) }) })}
                ariaLabel={t('hydration.history_title')}
                overLabel=""
                missingText={NO_VALUE}
              />
              {goalMl === null ? null : (
                <p className="text-text-2 text-sm">
                  {t('hydration.goal_met', { met: history.met, total: history.completed })}
                  {history.missing > 0
                    ? ` · ${t('hydration.history_missing', { count: history.missing })}`
                    : ''}
                </p>
              )}
            </>
          )}
        </Card>

        <Card className="flex flex-col gap-3 p-6">
          <h2 className="text-label font-semibold">{t('hydration.setup_title')}</h2>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-text-2">{t('hydration.setup_goal')}</dt>
              <dd className="font-semibold">{goalMl === null ? NO_VALUE : fmt.volume(goalMl)}</dd>
            </div>
            <div>
              <dt className="text-text-2">{t('hydration.setup_glass')}</dt>
              <dd className="font-semibold">{fmt.volume(config?.glassSizeMl)}</dd>
            </div>
            <div>
              <dt className="text-text-2">{t('hydration.setup_reminders')}</dt>
              <dd className="font-semibold">
                {reminders.data
                  ? reminders.data.waterRemindersEnabled
                    ? t('hydration.reminders_every', {
                        count: Number(reminders.data.waterReminderIntervalMinutes),
                      })
                    : t('hydration.reminders_off')
                  : NO_VALUE}
              </dd>
            </div>
          </dl>
          <LoadError queries={[reminders]} title={t('hydration.setup_reminders')} />
        </Card>
      </div>
    </PageContainer>
  );
}
