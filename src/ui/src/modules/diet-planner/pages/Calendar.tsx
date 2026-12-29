import { useHousehold } from '@modules/household';
import { loadFailed, saveErrorKey } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Select,
  Skeleton,
  Button,
  PageContainer,
  PageHeader,
  SegmentedControl,
} from '@shared/components/ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@shared/components/ui/Dialog';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { useMediaQuery } from '@shared/hooks/useMediaQuery';
import { usePreferences } from '@shared/hooks/usePreferences';
import { Apple, ChevronLeft, ChevronRight, Clock, Plus, Upload } from 'lucide-react';
import { useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';

import { useGoals } from '../api/hooks/useGoals';
import { useMealSchedule } from '../api/hooks/useMealSchedule';
import {
  useMeals,
  useCreateMeal,
  useUpdateMeal,
  useCompleteMeal,
  useResetMeal,
  useBulkCompleteMeals,
  type MealEntryDto,
} from '../api/hooks/useMeals';
import { CopyMealDialog } from '../components/calendar/CopyMealDialog';
import { CopyPreviousWeek } from '../components/calendar/CopyPreviousWeek';
import { MissedMeals } from '../components/calendar/MissedMeals';
import { MissingSchedule } from '../components/calendar/MissingSchedule';
import { MoveMealDialog } from '../components/calendar/MoveMealDialog';
import { WeekGrid } from '../components/calendar/WeekGrid';
import { WeekMeters, type WeekTotals } from '../components/calendar/WeekMeters';
import { DayView } from '../components/calendar-day/DayView';
import { DeleteMealDialog } from '../components/diet-plans/DeleteMealDialog';
import { MealForm } from '../components/diet-plans/MealForm';
import { MealOverrideDialog } from '../components/diet-plans/MealOverrideDialog';
import { SnackDialog } from '../components/diet-plans/SnackDialog';
import { MealScheduleForm } from '../components/settings/MealScheduleForm';
import {
  canCopy,
  isPlanned,
  missingMeals,
  type PlannedMeal,
  type WeekCopyMeal,
} from '../utils/copyMeals';
import { canWriteLibrary, mealAccess, plannableMembers } from '../utils/householdAccess';
import { slotAt } from '../utils/slotAt';
import { getWeekStart, SHORT_WEEK_DAYS, shortWeek } from '../utils/week';

function formatLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(year)}-${month}-${day}`;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseLocalDate(value: string | null): Date | null {
  if (value === null || !ISO_DATE_RE.test(value)) return null;
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  return d;
}

function resolveSelectedDay(dateParam: string | null): Date {
  const parsed = parseLocalDate(dateParam);
  if (parsed !== null) return parsed;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

const EMPTY_TOTALS: WeekTotals = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };

type CalendarView = 'week' | 'day';

export default function Calendar() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const dateHeadingRef = useRef<HTMLHeadingElement>(null);

  const narrow = useMediaQuery('(max-width: 767px)');
  // Below Tailwind's `lg`, where seven columns do not fit.
  const compact = useMediaQuery('(width < 64rem)');
  const explicitView = searchParams.get('view');
  const view: CalendarView =
    explicitView === 'day' || explicitView === 'week' ? explicitView : narrow ? 'day' : 'week';

  // Single shared anchor — interpreted as the selected day in day view, or any
  // day within the shown week in week view. Toggling views keeps you on the
  // same date so week ↔ day navigation feels continuous.
  const selectedDay = resolveSelectedDay(searchParams.get('date'));

  const { prefs } = usePreferences();
  const weekStart = getWeekStart(selectedDay, prefs.weekStart);

  function updateParams(patch: Record<string, string | null>, options: { replace?: boolean } = {}) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: options.replace ?? true },
    );
  }

  function setView(next: CalendarView) {
    // View switch is a meaningful navigation step — push so back returns to the previous view.
    updateParams({ view: next }, { replace: false });
  }

  // Whose plan is shown: `?person=<id>` for another household member, absent = the caller.
  // From the household sync, not the diet profile — a caller without a profile still has a person id.
  const { members, myRole, myPersonId: callerPersonId } = useHousehold();
  const myPersonId = callerPersonId ?? undefined;
  const personParam = searchParams.get('person');
  const viewed = members.find((m) => m.personId === personParam && m.personId !== myPersonId);
  const personId = viewed?.personId;
  const { canPlan, canLog } = mealAccess(myRole, myPersonId, viewed);
  const assignees = plannableMembers(members, myRole, myPersonId).map((m) => ({
    value: m.personId === myPersonId ? '' : m.personId,
    name: m.displayName,
  }));

  const [mealFormOpen, setMealFormOpen] = useState(false);
  const [mealFormDate, setMealFormDate] = useState('');
  const [mealFormSlotId, setMealFormSlotId] = useState('');
  const [editingMeal, setEditingMeal] = useState<PlannedMeal | null>(null);
  const [deletingMeal, setDeletingMeal] = useState<MealEntryDto | null>(null);
  const [copyingMeal, setCopyingMeal] = useState<MealEntryDto | null>(null);
  const [movingMeal, setMovingMeal] = useState<MealEntryDto | null>(null);
  const [resettingMeal, setResettingMeal] = useState<MealEntryDto | null>(null);

  const scheduleQuery = useMealSchedule(personId);
  const schedule = scheduleQuery.data;
  const slots = (schedule?.slots ?? []).toSorted(
    (a, b) => Number(a.sortOrder) - Number(b.sortOrder),
  );

  // `null` while loading or failed: only a schedule that was read and has no slots counts.
  const noSchedule = schedule !== undefined && slots.length === 0;
  // Whose meal times the dialog edits; fixed when it opens.
  const [timesFor, setTimesFor] = useState<string | null>(null);
  const setUpTimes = (id: string) => {
    setMealFormOpen(false);
    setTimesFor(id);
  };
  const missingSchedule = (member: typeof viewed) => (
    <MissingSchedule member={member} myRole={myRole} myPersonId={myPersonId} onSetUp={setUpTimes} />
  );

  const createMeal = useCreateMeal();
  const updateMeal = useUpdateMeal();
  const completeMeal = useCompleteMeal();
  const resetMeal = useResetMeal();
  const bulkCompleteMeals = useBulkCompleteMeals();
  const [overridingMeal, setOverridingMeal] = useState<MealEntryDto | null>(null);
  // Open while set: with the snack to change, or without one to add it.
  const [snackForm, setSnackForm] = useState<{ snack?: MealEntryDto } | null>(null);

  const weekStartDate = new Date(weekStart);
  const weekEndDate = new Date(weekStartDate);
  weekEndDate.setDate(weekEndDate.getDate() + 6);
  const weekRange = {
    from: formatLocalDate(weekStartDate),
    to: formatLocalDate(weekEndDate),
  };

  const goalsQuery = useGoals();
  const goals = goalsQuery.data;

  const weekQuery = useMeals({
    from: weekRange.from,
    to: weekRange.to,
    ...(personId !== undefined ? { personId } : {}),
  });

  // Kept here by week and person: the offer to copy goes away once the week has meals.
  const [weekCopies, setWeekCopies] = useState<Record<string, WeekCopyMeal[]>>({});
  const weekCopyKey = `${weekRange.from} ${personId ?? 'me'}`;
  const weekCopy = weekCopies[weekCopyKey] ?? [];
  // Until the week has a planned meal, the offer to copy stands instead of the list.
  const plan =
    !weekQuery.isPlaceholderData && weekQuery.data?.some(isPlanned) ? weekQuery.data : undefined;
  const missedMeals = plan ? missingMeals(weekCopy, plan) : [];
  // A meal that was found once stays found, also when it is deleted or moved later. Set while
  // rendering, so that no frame shows the old list.
  if (plan && weekCopy.some((meal) => !meal.copied && !missedMeals.includes(meal))) {
    setWeekCopies((copies) => ({
      ...copies,
      [weekCopyKey]: weekCopy.map((meal) => ({ ...meal, copied: !missedMeals.includes(meal) })),
    }));
  }

  // Everything planned for the week, eaten or not (meal quantities already include overrides).
  const weeklyTotals = (weekQuery.data ?? []).reduce<WeekTotals>(
    (acc, meal) => ({
      calories: acc.calories + Number(meal.calories),
      protein: acc.protein + Number(meal.protein),
      carbs: acc.carbs + Number(meal.carbs),
      fat: acc.fat + Number(meal.fat),
      fiber: acc.fiber + Number(meal.fiber),
    }),
    EMPTY_TOTALS,
  );

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStartDate);
    d.setDate(d.getDate() + i);
    return d;
  });
  const selectedDate = formatLocalDate(selectedDay);
  const short = shortWeek(weekDays.findIndex((day) => formatLocalDate(day) === selectedDate));
  // The meals and the meters below stay those of the whole week.
  const shownDays = compact ? weekDays.slice(short.start, short.start + SHORT_WEEK_DAYS) : weekDays;

  const openCreateForm = (date: string, slotId: string) => {
    setEditingMeal(null);
    setMealFormDate(date);
    setMealFormSlotId(slotId);
    setMealFormOpen(true);
  };

  const openEditForm = (meal: MealEntryDto) => {
    if (!isPlanned(meal)) {
      setSnackForm({ snack: meal });
      return;
    }
    setEditingMeal(meal);
    setMealFormOpen(true);
  };

  const handleFormSubmit = async (data: {
    personId: string | null;
    date: string;
    mealSlotId: string;
    recipeId: string;
    servings: number;
    notes: string;
    mealTime: string | null;
    clientRequestId: string;
  }) => {
    const { personId: assignee, clientRequestId, ...fields } = data;
    // The old position means nothing on another day or in another slot.
    const unmoved = editingMeal?.date === data.date && editingMeal.mealSlotId === data.mealSlotId;
    const payload = { ...fields, sequenceOrder: unmoved ? editingMeal.sequenceOrder : null };
    try {
      if (editingMeal) {
        await updateMeal.mutateAsync({ id: editingMeal.id, data: payload });
        toast.success(t('meal_form.edit_success'));
      } else {
        await createMeal.mutateAsync({ ...payload, personId: assignee, clientRequestId });
        toast.success(t('meal_form.add_success'));
      }
      return true;
    } catch (error) {
      toast.error(
        t(saveErrorKey(error, editingMeal ? 'meal_form.edit_error' : 'meal_form.add_error')),
      );
      return false;
    }
  };

  const handleComplete = async (meal: MealEntryDto) => {
    try {
      await completeMeal.mutateAsync(meal.id);
      toast.success(t('calendar.meal_action_success.done'));
    } catch (error) {
      toast.error(t(saveErrorKey(error, 'calendar.meal_action_error.done')));
    }
  };

  const handleReset = async (meal: MealEntryDto) => {
    try {
      await resetMeal.mutateAsync(meal.id);
      toast.success(t('calendar.meal_action_success.reset'));
      // Another meal's question may have been opened while this one was on its way.
      setResettingMeal((current) => (current?.id === meal.id ? null : current));
    } catch (error) {
      toast.error(t(saveErrorKey(error, 'calendar.meal_action_error.reset')));
    }
  };

  // Reverting a modified meal deletes what was recorded as eaten, so that one is asked about.
  const requestReset = (meal: MealEntryDto) => {
    if (meal.status === 'Modified') setResettingMeal(meal);
    else void handleReset(meal);
  };

  const handleBulkComplete = async (date: string) => {
    try {
      const result = await bulkCompleteMeals.mutateAsync({ date, personId });
      const completed = Number(result.completed);
      if (completed > 0) {
        toast.success(t('calendar.bulk_complete.success', { count: completed }));
      }
    } catch (error) {
      toast.error(t(saveErrorKey(error, 'calendar.bulk_complete.error')));
    }
  };

  const shiftDate = (days: number) => {
    const d = new Date(selectedDay);
    d.setDate(d.getDate() + days);
    updateParams({ date: formatLocalDate(d) });
  };

  const goToWeekDay = (offset: number) => {
    const d = new Date(weekStartDate);
    d.setDate(d.getDate() + offset);
    updateParams({ date: formatLocalDate(d) });
  };
  const goToPrevWeek = () => {
    if (compact) goToWeekDay(short.previous);
    else shiftDate(-7);
  };
  const goToNextWeek = () => {
    if (compact) goToWeekDay(short.next);
    else shiftDate(7);
  };
  const goToPrevDay = () => {
    shiftDate(-1);
  };
  const goToNextDay = () => {
    shiftDate(1);
  };
  const goToToday = () => {
    updateParams({ date: null }, { replace: false });
    dateHeadingRef.current?.focus();
    dateHeadingRef.current?.scrollIntoView({ block: 'nearest' });
  };

  const dayDateStr = formatLocalDate(selectedDay);
  const todayStr = formatLocalDate(new Date());
  const dayRange = view === 'day' ? { from: dayDateStr, to: dayDateStr } : weekRange;
  const dayQuery = useMeals({
    from: dayRange.from,
    to: dayRange.to,
    ...(personId !== undefined ? { personId } : {}),
  });
  // Without the meal times there are no rows, which would look like a plan without meals.
  const planQueries = [view === 'day' ? dayQuery : weekQuery, scheduleQuery];
  const planFailed = planQueries.some(loadFailed);
  // Placeholder data is another day or week: on the shown dates it would be an empty plan.
  const planLoading = planQueries.some((query) => query.isPending || query.isPlaceholderData);

  const rangeLabel =
    view === 'week'
      ? fmt.dayRange(shownDays[0], shownDays.at(-1))
      : fmt.dayRange(weekDays[0], weekDays[6]);
  const calorieTarget = viewed ? null : (goals?.dailyCalorieTarget ?? null);
  const firstSlot = slots[0];

  return (
    <PageContainer className="animate-fade-in-up">
      <PageHeader
        title={t('calendar.title')}
        subtitle={
          calorieTarget === null
            ? rangeLabel
            : t('calendar.subtitle_target', { range: rangeLabel, kcal: fmt.energy(calorieTarget) })
        }
        actions={
          <>
            {canWriteLibrary(myRole) && (
              <Button variant="outline" size="xl" asChild>
                <Link to="/diet-planner/import">
                  <Upload className="size-4" />
                  {t('calendar.import')}
                </Link>
              </Button>
            )}
            {viewed?.isManaged && canLog && firstSlot ? (
              <Button
                variant="outline"
                size="xl"
                onClick={() => {
                  setTimesFor(viewed.personId);
                }}
              >
                <Clock className="size-4" />
                {t('meal_schedule.edit_times')}
              </Button>
            ) : null}
            {/* It is already eaten, so not on a day to come. */}
            {view === 'day' && canLog && firstSlot && dayDateStr <= todayStr ? (
              <Button
                variant="outline"
                size="xl"
                onClick={() => {
                  setSnackForm({});
                }}
              >
                <Apple className="size-4" />
                {t('snack_form.add_title')}
              </Button>
            ) : null}
            {canPlan && firstSlot ? (
              <Button
                size="xl"
                onClick={() => {
                  const shown = shownDays.map(formatLocalDate);
                  const weekDate = shown.includes(todayStr)
                    ? todayStr
                    : (shown[0] ?? weekRange.from);
                  openCreateForm(view === 'day' ? dayDateStr : weekDate, firstSlot.id);
                }}
              >
                <Plus className="size-4" />
                {t('calendar.add_meal')}
              </Button>
            ) : null}
          </>
        }
      />
      {/* Its first heading is the date: a button that goes away leaves the focus there. */}
      <div>
        {/* Controls */}
        <h2 ref={dateHeadingRef} tabIndex={-1} className="sr-only">
          {view === 'week'
            ? compact
              ? rangeLabel
              : t('diet_plan_detail.week_of', {
                  date: fmt.dayLong(weekDays[0], { weekday: false }),
                })
            : fmt.dayLong(selectedDay)}
        </h2>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {members.length > 1 && (
              <div className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" className="text-muted-foreground text-sm">
                  {t('calendar.person_for')}
                </span>
                <div className="w-44 min-w-0">
                  <Select
                    aria-label={t('calendar.person_filter')}
                    value={personId ?? myPersonId ?? ''}
                    onChange={(e) => {
                      const next = e.target.value;
                      updateParams(
                        { person: next === myPersonId ? null : next },
                        { replace: false },
                      );
                    }}
                  >
                    {/* Every member is readable; a null role only reuses the caller-first order. */}
                    {plannableMembers(members, null, myPersonId).map((m) => (
                      <option key={m.personId} value={m.personId}>
                        {m.displayName}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            )}
            <SegmentedControl
              label={t('calendar.view_label')}
              value={view}
              onChange={setView}
              options={[
                { value: 'day', label: t('calendar.day_view') },
                { value: 'week', label: t('calendar.week_view') },
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={view === 'week' ? goToPrevWeek : goToPrevDay}
              aria-label={t('common.previous')}
              className="border-border bg-card text-text-2 hover:border-border-strong hover:text-foreground rounded-12px grid size-11 place-items-center border transition-colors"
            >
              <ChevronLeft className="size-4" />
            </button>
            <Button variant="outline" className="min-h-11" onClick={goToToday}>
              {t(view === 'week' && !compact ? 'calendar.this_week' : 'calendar.today')}
            </Button>
            <button
              type="button"
              onClick={view === 'week' ? goToNextWeek : goToNextDay}
              aria-label={t('common.next')}
              className="border-border bg-card text-text-2 hover:border-border-strong hover:text-foreground rounded-12px grid size-11 place-items-center border transition-colors"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>

        {view === 'day' && (
          <div
            className="mb-5 grid grid-cols-7 gap-1"
            role="group"
            aria-label={t('calendar.choose_day')}
          >
            {weekDays.map((day) => (
              <Button
                key={formatLocalDate(day)}
                variant={formatLocalDate(day) === dayDateStr ? 'default' : 'outline'}
                className="h-auto min-h-14 min-w-0 flex-col px-1"
                aria-pressed={formatLocalDate(day) === dayDateStr}
                aria-label={fmt.dayLong(day)}
                onClick={() => {
                  updateParams({ date: formatLocalDate(day) }, { replace: false });
                }}
              >
                <span className="text-xs">{fmt.weekday(day)}</span>
                <span>{day.getDate()}</span>
              </Button>
            ))}
          </div>
        )}
        {missedMeals.length > 0 && (
          <MissedMeals
            meals={missedMeals}
            onClose={() => {
              setWeekCopies((copies) => ({ ...copies, [weekCopyKey]: [] }));
              dateHeadingRef.current?.focus();
            }}
          />
        )}
        <LoadError queries={planQueries} />
        {view === 'day' &&
          !planFailed &&
          (planLoading ? (
            <Skeleton className="h-72 w-full" />
          ) : noSchedule ? (
            missingSchedule(viewed)
          ) : (
            <DayView
              date={dayDateStr}
              slots={slots.map((s) => ({
                id: s.id,
                name: s.name,
                defaultTime: s.defaultTime,
                sortOrder: s.sortOrder,
              }))}
              meals={dayQuery.data ?? []}
              onAddMeal={(slotId) => {
                openCreateForm(dayDateStr, slotId);
              }}
              onEditMeal={openEditForm}
              onDeleteMeal={setDeletingMeal}
              onCompleteMeal={(meal) => void handleComplete(meal)}
              onResetMeal={requestReset}
              onOverrideMeal={setOverridingMeal}
              onCopyMeal={setCopyingMeal}
              onMoveMeal={setMovingMeal}
              canPlan={canPlan}
              canLog={canLog}
              otherPerson={viewed !== undefined}
            />
          ))}

        {view === 'week' && !planFailed && noSchedule ? missingSchedule(viewed) : null}
        {view === 'week' &&
        canPlan &&
        !planFailed &&
        !planLoading &&
        !noSchedule &&
        // A snack is not planned, so a week with nothing else can still be filled.
        weekQuery.data?.every((meal) => !isPlanned(meal)) ? (
          <CopyPreviousWeek
            weekStart={weekStart}
            personId={personId}
            onCopied={(meals) => {
              setWeekCopies((copies) => ({ ...copies, [weekCopyKey]: meals }));
            }}
          />
        ) : null}
        {view === 'week' && !planFailed && !noSchedule ? (
          <WeekGrid
            weekDays={shownDays}
            compact={compact}
            slots={slots.map((s) => ({
              id: s.id,
              name: s.name,
              sortOrder: s.sortOrder,
              defaultTime: s.defaultTime,
            }))}
            meals={weekQuery.data ?? []}
            calorieTarget={calorieTarget}
            loading={planLoading}
            bulkPending={bulkCompleteMeals.isPending}
            onAddMeal={openCreateForm}
            onEditMeal={openEditForm}
            onCompleteMeal={(meal) => void handleComplete(meal)}
            onResetMeal={requestReset}
            onOverrideMeal={setOverridingMeal}
            onCopyMeal={setCopyingMeal}
            onMoveMeal={setMovingMeal}
            onDeleteMeal={setDeletingMeal}
            onBulkComplete={(date) => void handleBulkComplete(date)}
            canPlan={canPlan}
            canLog={canLog}
            showPerson={viewed !== undefined}
          />
        ) : null}

        {view === 'week' &&
          !viewed &&
          !planFailed &&
          (loadFailed(goalsQuery) ? (
            <LoadError queries={[goalsQuery]} className="mt-6" />
          ) : planLoading || goals === undefined ? (
            <Skeleton className="mt-6 h-40 w-full" />
          ) : (
            <WeekMeters totals={weeklyTotals} goals={goals} />
          ))}

        <MealForm
          key={`${editingMeal?.id ?? 'new'}-${String(mealFormOpen)}`}
          open={mealFormOpen}
          onClose={() => {
            setMealFormOpen(false);
            setEditingMeal(null);
          }}
          onSubmit={handleFormSubmit}
          initialDate={editingMeal ? undefined : mealFormDate}
          initialMealSlotId={editingMeal ? undefined : mealFormSlotId}
          initialValues={
            editingMeal
              ? {
                  date: editingMeal.date,
                  mealSlotId: editingMeal.mealSlotId,
                  recipeId: editingMeal.recipeId,
                  recipeName: editingMeal.recipeName ?? '',
                  servings: Number(editingMeal.servings),
                  notes: editingMeal.notes ?? '',
                  mealTime: editingMeal.mealTime?.slice(0, 5) ?? '',
                }
              : undefined
          }
          assignees={assignees}
          initialPersonId={personId ?? ''}
          mode={editingMeal ? 'edit' : 'create'}
          missingSchedule={(id) =>
            missingSchedule(members.find((m) => m.personId === id && m.personId !== myPersonId))
          }
        />

        <Dialog
          open={timesFor !== null}
          onOpenChange={(v) => {
            if (!v) setTimesFor(null);
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {t('meal_schedule.times_for', {
                  name: members.find((m) => m.personId === timesFor)?.displayName ?? '',
                })}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {t('meal_schedule.subtitle')}
              </DialogDescription>
            </DialogHeader>
            {timesFor !== null && (
              <MealScheduleForm
                key={timesFor}
                personId={timesFor}
                onSuccess={() => {
                  setTimesFor(null);
                }}
              />
            )}
          </DialogContent>
        </Dialog>

        {/* Closed meanwhile, and perhaps opened again for another meal: that one stays. */}
        {copyingMeal !== null && canCopy(copyingMeal) && (
          <CopyMealDialog
            key={copyingMeal.id}
            meal={copyingMeal}
            personId={personId}
            onClose={() => {
              setCopyingMeal((current) => (current?.id === copyingMeal.id ? null : current));
            }}
          />
        )}
        {movingMeal !== null && isPlanned(movingMeal) && (
          <MoveMealDialog
            key={movingMeal.id}
            meal={movingMeal}
            slots={slots}
            fallbackFocus={dateHeadingRef}
            onClose={() => {
              setMovingMeal((current) => (current?.id === movingMeal.id ? null : current));
            }}
          />
        )}

        {overridingMeal !== null && (
          <MealOverrideDialog
            open
            onClose={() => {
              setOverridingMeal(null);
            }}
            meal={overridingMeal}
          />
        )}

        <Dialog
          open={resettingMeal !== null}
          onOpenChange={(v) => {
            if (!v) setResettingMeal(null);
          }}
        >
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{t('calendar.reset_confirm.title')}</DialogTitle>
            </DialogHeader>
            <DialogDescription>
              {t('calendar.reset_confirm.description', {
                name: resettingMeal?.actualRecipe?.name ?? resettingMeal?.recipeName ?? '',
              })}
            </DialogDescription>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setResettingMeal(null);
                }}
                disabled={resetMeal.isPending}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (resettingMeal) void handleReset(resettingMeal);
                }}
                disabled={resetMeal.isPending}
              >
                {t('calendar.meal_actions.reset')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {snackForm !== null && (
          <SnackDialog
            snack={snackForm.snack}
            personId={personId}
            initialDate={dayDateStr}
            // The time of day says nothing about another day.
            initialSlotId={dayDateStr === todayStr ? slotAt(slots, new Date()) : undefined}
            fallbackFocus={dateHeadingRef}
            onClose={() => {
              setSnackForm(null);
            }}
          />
        )}

        {/* Closed meanwhile, and perhaps opened again for another meal: that one stays. */}
        {deletingMeal !== null && (
          <DeleteMealDialog
            key={deletingMeal.id}
            meal={deletingMeal}
            fallbackFocus={dateHeadingRef}
            onClose={() => {
              setDeletingMeal((current) => (current?.id === deletingMeal.id ? null : current));
            }}
          />
        )}
      </div>
    </PageContainer>
  );
}
