import { api } from '@modules/diet-planner/api/client';
import { useChangeRecipeImage } from '@modules/diet-planner/api/hooks/useRecipeImage';
import { useCreateRecipe } from '@modules/diet-planner/api/hooks/useRecipes';
import { saveErrorKey } from '@shared/api/httpError';
import { PageContainer, PageHeader } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { forgetUnsavedInput } from '@shared/lib/leaveGuard';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from 'react-oidc-context';
import { useNavigate } from 'react-router-dom';

import { RecipeForm, type RecipeFormData } from '../../components/recipes/RecipeForm';
import {
  RecipePhotoField,
  type RecipePhotoChange,
} from '../../components/recipes/RecipePhotoField';
import { useRecipeImageScope } from '../../hooks/useRecipeImageScope';
import { useStillOnPage } from '../../hooks/useStillOnPage';
import { recipePhotoErrorKey } from '../../utils/recipePhotoError';
import { sharesPrivateProduct } from '../../utils/sharesPrivateProduct';

async function resolveIngredient(ing: RecipeFormData['ingredients'][number]) {
  if (ing.productId) {
    return { productId: ing.productId, amount: ing.amount, unit: ing.unit };
  }
  // Resolve product name → ID
  const response = await api.GET('/api/v1/products', {
    params: { query: { Search: ing.productName, PageSize: 10 } },
  });
  const items =
    (response.data as { items: { id: string; name: string }[] } | undefined)?.items ?? [];
  const product = items.find((p) => p.name === ing.productName);
  if (!product) throw new Error(`Product "${ing.productName}" not found`);
  return { productId: product.id, amount: ing.amount, unit: ing.unit };
}

export default function RecipeCreate() {
  const auth = useAuth();
  const [round, setRound] = useState(0);
  return (
    <RecipeCreateContent
      // Another user starts with an empty form.
      key={`${auth.user?.profile.sub ?? ''}:${String(round)}`}
      onSaved={() => {
        setRound((current) => current + 1);
      }}
    />
  );
}

interface RecipeCreateContentProps {
  /** Empties the form: React can bring this very page back when the user returns before the next one has loaded. */
  onSaved: () => void;
}

function RecipeCreateContent({ onSaved }: RecipeCreateContentProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const createMutation = useCreateRecipe();
  const changePhoto = useChangeRecipeImage(useRecipeImageScope());
  const watchPage = useStillOnPage();
  const [photo, setPhoto] = useState<RecipePhotoChange>();
  const [photoError, setPhotoError] = useState<readonly string[] | null>(null);
  const saving = createMutation.isPending || changePhoto.isPending;

  const handleSubmit = async (data: RecipeFormData) => {
    const isStillOnPage = watchPage();
    const request = {
      name: data.name,
      description: data.description ?? null,
      instructions: data.instructions ?? null,
      servings: data.servings,
      prepTimeMinutes: data.prepTimeMinutes ?? null,
      visibility: data.visibility,
    };
    let id: string;
    try {
      const ingredients = await Promise.all(data.ingredients.map(resolveIngredient));
      id = await createMutation.mutateAsync({ ...request, ingredients });
    } catch (error) {
      toast.error(
        t(
          sharesPrivateProduct(error)
            ? 'recipe_form.private_product_error'
            : saveErrorKey(error, 'recipe_form.create_error'),
        ),
      );
      return;
    }
    if (photo) {
      try {
        await changePhoto.mutateAsync({ id, file: photo });
      } catch (error) {
        const keys = ['recipe_photo.created_without_photo', recipePhotoErrorKey(error, photo)];
        toast.error(keys.map((key) => t(key)).join(' '));
        onSaved();
        if (!isStillOnPage()) return;
        // The recipe exists now: go on in its edit form, where saving again cannot create a second one.
        forgetUnsavedInput();
        void navigate(`/diet-planner/recipes/${id}/edit`, {
          replace: true,
          flushSync: true,
          state: { photoError: keys },
        });
        return;
      }
    }
    toast.success(t('recipe_form.create_success'));
    onSaved();
    if (!isStillOnPage()) return;
    // Not a transition: that would keep this form on screen while the next page loads.
    forgetUnsavedInput();
    void navigate(`/diet-planner/recipes/${id}`, { flushSync: true });
  };

  return (
    <PageContainer className="animate-fade-in-up">
      <PageHeader
        title={t('recipe_form.create_title')}
        subtitle={t('recipe_form.create_subtitle')}
        breadcrumb={[
          { label: t('recipes.title'), href: '/diet-planner/recipes' },
          { label: t('recipe_form.create_title') },
        ]}
      />

      <RecipeForm
        onSubmit={handleSubmit}
        isSubmitting={saving}
        photoChanged={photo !== undefined}
        submitLabel={t('recipe_form.create_btn')}
        photoField={
          <RecipePhotoField
            value={photo}
            onChange={setPhoto}
            error={photoError}
            onError={setPhotoError}
          />
        }
      />
    </PageContainer>
  );
}
