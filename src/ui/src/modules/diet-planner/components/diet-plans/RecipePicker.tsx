import { useRecipes } from '@modules/diet-planner/api/hooks/useRecipes';
import { Combobox } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { useTranslation } from 'react-i18next';

import { RecipeThumbnail } from '../recipes/RecipeThumbnail';

import { searchMessage, type PickedItem } from './pickers';

export interface RecipePickerProps {
  id: string;
  listLabel: string;
  placeholder: string;
  value: PickedItem;
  onChange: (value: PickedItem) => void;
}

export function RecipePicker({ id, listLabel, placeholder, value, onChange }: RecipePickerProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  // A picked name is not a search: the list then offers everything, not only the current choice.
  const query = useRecipes({ search: value.id ? '' : value.name, pageSize: 20 });
  const recipes = query.data?.items ?? [];

  return (
    <Combobox
      id={id}
      listLabel={listLabel}
      placeholder={placeholder}
      value={value.name}
      onValueChange={(name) => {
        onChange({ id: '', name });
      }}
      options={recipes.map((recipe) => ({
        id: recipe.id,
        name: recipe.name,
        media: (
          <RecipeThumbnail
            id={recipe.id}
            image={recipe.image}
            className="border-border size-10 rounded-lg border"
          />
        ),
        detail: recipe.nutritionPerServing
          ? fmt.energy(Number(recipe.nutritionPerServing.calories))
          : undefined,
      }))}
      selectedId={value.id}
      onSelect={({ id: recipeId, name }) => {
        onChange({ id: recipeId, name });
      }}
      message={searchMessage(t, query, recipes.length, 'meal_form.no_recipes')}
    />
  );
}
