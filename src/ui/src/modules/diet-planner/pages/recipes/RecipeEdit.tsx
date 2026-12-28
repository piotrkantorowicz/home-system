import { useChangeRecipeImage } from '@modules/diet-planner/api/hooks/useRecipeImage';
import { recipeOptions, useUpdateRecipe } from '@modules/diet-planner/api/hooks/useRecipes';
import { saveErrorKey } from '@shared/api/httpError';
import { EmptyState, PageContainer, PageHeader } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { forgetUnsavedInput } from '@shared/lib/leaveGuard';
import { useSuspenseQuery } from '@tanstack/react-query';
import { BookOpen } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from 'react-oidc-context';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { RecipeForm, type RecipeFormData } from '../../components/recipes/RecipeForm';
import {
  RecipePhotoField,
  type RecipePhotoChange,
} from '../../components/recipes/RecipePhotoField';
import { useRecipeImageScope } from '../../hooks/useRecipeImageScope';
import { useStillOnPage } from '../../hooks/useStillOnPage';
import { recipePhotoErrorKey } from '../../utils/recipePhotoError';
import { sharesPrivateProduct } from '../../utils/sharesPrivateProduct';
import { toVisibility } from '../../utils/visibility';

/** Set by the create page when the recipe was saved but its photo was not. */
function photoErrorFrom(state: unknown): readonly string[] | null {
  return typeof state === 'object' &&
    state !== null &&
    'photoError' in state &&
    Array.isArray(state.photoError) &&
    state.photoError.every((key) => typeof key === 'string')
    ? state.photoError
    : null;
}

export default function RecipeEdit() {
  const auth = useAuth();
  const { id } = useParams<{ id: string }>();
  // Another user or another recipe starts with a fresh form.
  return <RecipeEditContent key={`${auth.user?.profile.sub ?? ''}:${id ?? ''}`} />;
}

function RecipeEditContent() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: recipe } = useSuspenseQuery(recipeOptions(id ?? ''));
  const updateMutation = useUpdateRecipe(id ?? '');
  const changePhoto = useChangeRecipeImage(useRecipeImageScope());
  const watchPage = useStillOnPage();
  const location = useLocation();
  const [photo, setPhoto] = useState<RecipePhotoChange>();
  // The history entry keeps its state, so a photo added since then makes the message outdated.
  const [photoError, setPhotoError] = useState(() =>
    recipe?.image ? null : photoErrorFrom(location.state),
  );
  const saving = updateMutation.isPending || changePhoto.isPending;

  const handleSubmit = async (data: RecipeFormData) => {
    const isStillOnPage = watchPage();
    setPhotoError(null);
    const request = {
      name: data.name,
      description: data.description ?? null,
      instructions: data.instructions ?? null,
      servings: data.servings,
      prepTimeMinutes: data.prepTimeMinutes ?? null,
      // null keeps the current visibility — only the creator may change it.
      visibility: recipe?.isOwner ? data.visibility : null,
      ingredients: data.ingredients.map((ing) => ({
        productId: ing.productId,
        amount: ing.amount,
        unit: ing.unit,
      })),
    };
    try {
      await updateMutation.mutateAsync(request);
    } catch (error) {
      toast.error(
        t(
          sharesPrivateProduct(error)
            ? 'recipe_form.private_product_error'
            : saveErrorKey(error, 'recipe_form.update_error'),
        ),
      );
      return;
    }
    if (photo || (photo === null && recipe?.image)) {
      try {
        await changePhoto.mutateAsync({ id: id ?? '', file: photo });
      } catch (error) {
        const keys = ['recipe_photo.saved_without_change', recipePhotoErrorKey(error, photo)];
        setPhotoError(keys);
        toast.error(keys.map((key) => t(key)).join(' '));
        return;
      }
    }
    toast.success(t('recipe_form.update_success'));
    // The user may come back to this form: the change is no longer pending.
    setPhoto(undefined);
    if (!isStillOnPage()) return;
    // Not a transition: that would keep this form on screen while the next page loads.
    forgetUnsavedInput();
    void navigate(`/diet-planner/recipes/${id ?? ''}`, { flushSync: true });
  };

  if (!recipe) {
    return (
      <PageContainer>
        <PageHeader title={t('recipes.title')} />
        <EmptyState
          icon={BookOpen}
          title={t('recipe_detail.not_found')}
          action={{ label: t('recipe_detail.back'), href: '/diet-planner/recipes' }}
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer className="animate-fade-in-up">
      <PageHeader
        title={t('recipe_form.edit_title')}
        subtitle={t('recipe_form.update_subtitle', { name: recipe.name })}
        breadcrumb={[
          { label: t('recipes.title'), href: '/diet-planner/recipes' },
          { label: recipe.name, href: `/diet-planner/recipes/${id ?? ''}` },
          { label: t('recipe_form.edit_title') },
        ]}
      />

      <RecipeForm
        defaultValues={{
          name: recipe.name,
          description: recipe.description ?? '',
          instructions: recipe.instructions ?? '',
          servings: Number(recipe.servings),
          prepTimeMinutes: recipe.prepTimeMinutes ? Number(recipe.prepTimeMinutes) : undefined,
          visibility: toVisibility(recipe.visibility),
          ingredients: recipe.ingredients.map((ing) => ({
            productId: ing.productId,
            productName: ing.productName,
            amount: Number(ing.amount),
            unit: ing.unit,
          })),
        }}
        onSubmit={handleSubmit}
        isSubmitting={saving}
        photoChanged={photo !== undefined}
        submitLabel={t('recipe_form.update_btn')}
        canChangeVisibility={recipe.isOwner}
        photoField={
          recipe.canEdit ? (
            <RecipePhotoField
              recipe={recipe}
              value={photo}
              onChange={setPhoto}
              error={photoError}
              onError={setPhotoError}
            />
          ) : null
        }
      />
    </PageContainer>
  );
}
