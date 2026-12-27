import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { Clock, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { macroEnergyShares } from '../../utils/macroEnergyShares';
import { VisibilityBadge } from '../VisibilityBadge';

import { RecipeThumbnail } from './RecipeThumbnail';

import type { RecipeDto } from '../../api/hooks/useRecipes';

type NumLike = number | string | null | undefined;

export interface RecipeCardData {
  id: string;
  name: string;
  servings: number | string;
  prepTimeMinutes?: NumLike;
  visibility: string;
  canEdit: boolean;
  image?: RecipeDto['image'];
  nutritionPerServing?: {
    calories: NumLike;
    protein: NumLike;
    carbs: NumLike;
    fat: NumLike;
  } | null;
}

const num = (v: NumLike): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

export interface RecipeCardProps {
  recipe: RecipeCardData;
  /** Fired on hover / focus of the detail link — warm the detail query before navigation. */
  onPrefetch?: () => void;
  onDelete: () => void;
}

export function RecipeCard({ recipe, onPrefetch, onDelete }: RecipeCardProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const per = recipe.nutritionPerServing;
  const shares = macroEnergyShares(per);
  const prep = num(recipe.prepTimeMinutes);
  const servings = num(recipe.servings) ?? 1;

  const meta = [
    prep !== null && prep > 0 ? t('recipes.prep_minutes', { count: prep }) : null,
    t('recipes.servings', { count: servings }),
  ].filter((x): x is string => x !== null);

  return (
    <div
      role="listitem"
      aria-label={recipe.name}
      className="border-border bg-card hover:border-primary has-[a:focus-visible]:ring-primary rounded-22px relative grid grid-cols-[auto_minmax(0,1fr)] gap-3 overflow-hidden border p-3 shadow-sm has-[a:focus-visible]:ring-2 sm:flex sm:flex-col sm:p-0"
    >
      <RecipeThumbnail
        id={recipe.id}
        image={recipe.image}
        className="size-28 rounded-2xl sm:aspect-4/3 sm:h-auto sm:w-full sm:rounded-none"
      />

      <div className="flex min-w-0 flex-col gap-2.5 sm:px-4">
        <Link
          to={`/diet-planner/recipes/${recipe.id}`}
          className="after:rounded-22px line-clamp-2 pr-8 text-[14.5px] font-bold after:absolute after:inset-0 focus:outline-none sm:pr-0"
          onMouseEnter={onPrefetch}
          onFocus={onPrefetch}
        >
          {recipe.name}
        </Link>
        <div className="absolute top-1 right-1 z-10">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t('common.actions')}
                className="text-muted-foreground hover:text-foreground grid size-11 place-items-center rounded-full"
              >
                <span className="sm:bg-card grid size-8 place-items-center rounded-full sm:shadow-sm">
                  <MoreVertical className="size-4" />
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link to={`/diet-planner/recipes/${recipe.id}`}>{t('common.view')}</Link>
              </DropdownMenuItem>
              {recipe.canEdit ? (
                <>
                  <DropdownMenuItem asChild>
                    <Link to={`/diet-planner/recipes/${recipe.id}/edit`}>
                      <Pencil className="size-4" />
                      {t('common.edit')}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={onDelete}
                    className="text-destructive focus:text-destructive"
                  >
                    <Trash2 className="size-4" />
                    {t('common.delete')}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="text-muted-foreground text-11-5px flex flex-wrap items-center gap-2">
          {prep !== null && prep > 0 ? <Clock className="size-3" aria-hidden /> : null}
          <span>{meta.join(' · ')}</span>
          {recipe.visibility === 'Household' ? null : (
            <VisibilityBadge visibility={recipe.visibility} />
          )}
        </div>

        <div className="tnum text-[22px] leading-none font-bold">
          {fmt.energy(num(per?.calories))}
        </div>
      </div>

      <div className="col-span-2 flex flex-col gap-2.5 sm:mt-auto sm:px-4 sm:pb-4">
        {shares ? (
          <div
            role="img"
            aria-label={t('recipes.macro_bar_aria', {
              protein: Math.round(shares.protein),
              carbs: Math.round(shares.carbs),
              fat: Math.round(shares.fat),
            })}
            className="bg-track flex h-2 overflow-hidden rounded-full"
          >
            <span className="bg-protein" style={{ width: `${String(shares.protein)}%` }} />
            <span className="bg-carbs" style={{ width: `${String(shares.carbs)}%` }} />
            <span className="bg-fat" style={{ width: `${String(shares.fat)}%` }} />
          </div>
        ) : null}

        <div className="text-text-2 text-12px tnum">
          {t('recipes.macro_line', {
            protein: fmt.grams(num(per?.protein)),
            carbs: fmt.grams(num(per?.carbs)),
            fat: fmt.grams(num(per?.fat)),
          })}
        </div>
      </div>
    </div>
  );
}
