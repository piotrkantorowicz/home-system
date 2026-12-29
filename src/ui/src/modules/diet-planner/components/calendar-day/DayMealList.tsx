import { canCopy, isPlanned } from '@modules/diet-planner/utils/copyMeals';
import {
  Badge,
  Card,
  CardContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import {
  Check,
  Copy,
  Ellipsis,
  MoveRight,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { eatenProductsText, isReplaced } from '../../utils/eatenMeal';
import { MealStatusBadge, type MealStatus } from '../diet-plans/MealStatusBadge';
import { MealThumbnail } from '../recipes/MealThumbnail';

import type { MealEntryDto } from '@modules/diet-planner/api/hooks/useMeals';

interface Slot {
  id: string;
  name: string;
  defaultTime: string;
  sortOrder: number | string;
}

export interface DayMealListProps {
  slots: Slot[];
  meals: MealEntryDto[];
  onAddMeal: (slotId: string) => void;
  onEditMeal: (meal: MealEntryDto) => void;
  onDeleteMeal: (meal: MealEntryDto) => void;
  onCopyMeal: (meal: MealEntryDto) => void;
  onMoveMeal: (meal: MealEntryDto) => void;
  onCompleteMeal: (meal: MealEntryDto) => void;
  onResetMeal: (meal: MealEntryDto) => void;
  onOverrideMeal: (meal: MealEntryDto) => void;
  /** Add, edit, delete controls (default true). */
  canPlan?: boolean;
  /** Complete, override, reset controls (default true). */
  canLog?: boolean;
  /** Badge each meal with its person — set when viewing someone else's plan. */
  showPerson?: boolean;
}

function num(v: number | string | null | undefined): number {
  if (v === null || v === undefined) return 0;
  return typeof v === 'number' ? v : Number(v);
}

export function DayMealList({
  slots,
  meals,
  onAddMeal,
  onEditMeal,
  onDeleteMeal,
  onCopyMeal,
  onMoveMeal,
  onCompleteMeal,
  onResetMeal,
  onOverrideMeal,
  canPlan = true,
  canLog = true,
  showPerson = false,
}: DayMealListProps) {
  const { t } = useTranslation();

  const mealsBySlot = Object.groupBy(meals, (meal) => meal.mealSlotId);

  if (slots.length === 0) {
    return (
      <div className="text-muted-foreground/60 rounded-lg border border-dashed p-8 text-center text-sm">
        {t('calendar.no_schedule')}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {slots.map((slot) => {
        const slotMeals = mealsBySlot[slot.id] ?? [];
        return (
          <section key={slot.id} className="space-y-2">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-semibold">
                {slot.name}{' '}
                <span className="text-muted-foreground ml-1 text-xs font-normal">
                  {slot.defaultTime.slice(0, 5)}
                </span>
              </h3>
              {canPlan && (
                <button
                  type="button"
                  onClick={() => {
                    onAddMeal(slot.id);
                  }}
                  className="text-muted-foreground hover:text-primary focus-visible:ring-primary -my-2 grid size-11 place-items-center rounded-md text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  aria-label={t('meal_form.add_title')}
                  title={t('meal_form.add_title')}
                >
                  <Plus className="size-5" />
                </button>
              )}
            </div>

            {slotMeals.length === 0 ? (
              <div className="text-muted-foreground/60 rounded-lg border border-dashed p-3 text-center text-xs">
                {t('diet_plan_detail.no_meal')}
              </div>
            ) : (
              slotMeals.map((meal) => (
                <MealRow
                  key={meal.id}
                  meal={meal}
                  slotTime={slot.defaultTime}
                  access={{ canPlan, canLog, showPerson }}
                  onEdit={() => {
                    onEditMeal(meal);
                  }}
                  onDelete={() => {
                    onDeleteMeal(meal);
                  }}
                  onCopy={() => {
                    onCopyMeal(meal);
                  }}
                  onMove={() => {
                    onMoveMeal(meal);
                  }}
                  onComplete={() => {
                    onCompleteMeal(meal);
                  }}
                  onReset={() => {
                    onResetMeal(meal);
                  }}
                  onOverride={() => {
                    onOverrideMeal(meal);
                  }}
                />
              ))
            )}
          </section>
        );
      })}
    </div>
  );
}

interface MealRowProps {
  meal: MealEntryDto;
  slotTime: string;
  access: { canPlan: boolean; canLog: boolean; showPerson: boolean };
  onEdit: () => void;
  onDelete: () => void;
  onCopy: () => void;
  onMove: () => void;
  onComplete: () => void;
  onReset: () => void;
  onOverride: () => void;
}

function MealRow({
  meal,
  slotTime,
  access: { canPlan, canLog, showPerson },
  onEdit,
  onDelete,
  onCopy,
  onMove,
  onComplete,
  onReset,
  onOverride,
}: MealRowProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const status = (meal.status as MealStatus | undefined) ?? 'Planned';
  const energy = fmt.energyParts(num(meal.calories));
  const products = eatenProductsText(meal, fmt.exactQuantity);
  const consumed = status === 'Done' || status === 'Modified';
  const planned = isPlanned(meal);
  // A snack is personal, like recording what was eaten: whoever may log it may change it.
  const canEdit = planned ? canPlan : canLog;
  const name = meal.actualRecipe?.name ?? meal.recipeName ?? products;
  // The slot heading already shows the slot's time; only a different one is worth repeating.
  const ownTime = meal.mealTime?.slice(0, 5);

  return (
    <Card className="hover:border-primary/40 transition-colors">
      <CardContent className="flex flex-wrap items-start gap-3 p-3 sm:flex-nowrap">
        <MealThumbnail meal={meal} className="size-16 rounded-lg" />
        {/* Nothing was changed about a snack: it had no plan. */}
        <MealStatusBadge status={planned ? status : 'Done'} className="mt-1 shrink-0" />

        <div className="min-w-0 flex-1">
          {isReplaced(meal) ? (
            <>
              {meal.actualRecipe && <RecipeName {...meal.actualRecipe} />}
              {products && <span className="block font-medium break-words">{products}</span>}
              {meal.recipeName !== null && (
                <span className="text-text-2 block text-xs break-words">
                  {t('calendar.planned_meal', { name: meal.recipeName })}
                </span>
              )}
            </>
          ) : (
            meal.recipeId !== null &&
            meal.recipeName !== null && (
              <RecipeName
                id={meal.recipeId}
                name={meal.recipeName}
                hidden={meal.recipeHidden}
                available={meal.recipeAvailable}
              />
            )
          )}
          {showPerson && meal.personName !== null && (
            <Badge variant="secondary" className="mt-1">
              {meal.personName}
            </Badge>
          )}
          <p className="text-muted-foreground mt-0.5 text-xs">
            {ownTime && ownTime !== slotTime.slice(0, 5) && `${ownTime} · `}
            {[
              // A snack has no recipe to count servings of.
              meal.recipeId !== null && t('recipes.servings', { count: num(meal.servings) || 1 }),
              meal.notes,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
            <Macro label={t('day_view.macro.protein')} value={num(meal.protein)} />
            <Macro label={t('day_view.macro.carbs')} value={num(meal.carbs)} />
            <Macro label={t('day_view.macro.fat')} value={num(meal.fat)} />
            {num(meal.fiber) > 0 && (
              <Macro label={t('day_view.macro.fiber')} value={num(meal.fiber)} />
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 max-sm:w-full max-sm:justify-end">
          <span className="numeral mr-1 text-base font-semibold">
            {energy.amount}
            <span className="text-muted-foreground ml-1 text-xs font-normal">{energy.unit}</span>
          </span>
          {canLog && planned && (
            <button
              type="button"
              aria-pressed={consumed}
              aria-label={t(consumed ? 'dashboard.meal_unmark' : 'dashboard.meal_mark', { name })}
              onClick={consumed ? onReset : onComplete}
              className="focus-visible:ring-ring grid size-11 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:outline-none"
            >
              <span
                className={cn(
                  'grid size-7 place-items-center rounded-full border-2',
                  consumed ? 'bg-series-2 border-series-2 text-highlight-ink' : 'border-input',
                )}
              >
                {consumed && <Check className="size-4" strokeWidth={3} />}
              </span>
            </button>
          )}
          {(canEdit || (canLog && planned)) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t('calendar.meal_actions.menu_for', { name })}
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring grid size-11 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:outline-none"
                >
                  <Ellipsis className="size-5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[180px]">
                {canLog && planned && (
                  <DropdownMenuItem onSelect={onOverride}>
                    <Sparkles />
                    {t('calendar.meal_actions.override')}
                  </DropdownMenuItem>
                )}
                {canLog && planned && status !== 'Planned' && (
                  <DropdownMenuItem onSelect={onReset}>
                    <RotateCcw />
                    {t('calendar.meal_actions.reset')}
                  </DropdownMenuItem>
                )}
                {canEdit && (
                  <>
                    {canLog && planned && <DropdownMenuSeparator />}
                    <DropdownMenuItem onSelect={onEdit}>
                      <Pencil />
                      {t('common.edit')}
                    </DropdownMenuItem>
                    {canCopy(meal) && (
                      <DropdownMenuItem onSelect={onCopy}>
                        <Copy />
                        {t('calendar.meal_actions.copy')}
                      </DropdownMenuItem>
                    )}
                    {planned && (
                      <DropdownMenuItem onSelect={onMove}>
                        <MoveRight />
                        {t('calendar.meal_actions.move')}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onSelect={onDelete}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 />
                      {t('common.delete')}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

interface RecipeNameProps {
  id: string;
  name: string;
  /** Another person's private recipe: the name only says so. */
  hidden: boolean;
  /** Whether there is a page to link to: not for a hidden or deleted recipe, or one of a former member. */
  available: boolean;
}

function RecipeName({ id, name, hidden, available }: RecipeNameProps) {
  if (hidden) return <span className="text-text-2 block font-medium italic">{name}</span>;
  if (!available) return <span className="block font-medium break-words">{name}</span>;
  return (
    <Link
      to={`/diet-planner/recipes/${id}`}
      title={name}
      className="touch-target relative block font-medium hover:underline"
    >
      {name}
    </Link>
  );
}

interface MacroProps {
  label: string;
  value: number;
}

function Macro({ label, value }: MacroProps) {
  const fmt = useFormat();
  return (
    <span>
      <span className="text-muted-foreground/70">{label}</span>{' '}
      <span className="text-foreground tnum font-medium">{fmt.grams(value)} g</span>
    </span>
  );
}
