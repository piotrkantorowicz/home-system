import { productOptions, useUpdateProduct } from '@modules/diet-planner/api/hooks/useProducts';
import { isNameTaken } from '@modules/diet-planner/utils/isNameTaken';
import { saveErrorKey } from '@shared/api/httpError';
import { EmptyState, PageContainer, PageHeader } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { forgetUnsavedInput } from '@shared/lib/leaveGuard';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Package } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';

import { ProductForm, type ProductFormData } from '../../components/products/ProductForm';
import { toVisibility } from '../../utils/visibility';

export default function ProductEdit() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const [nameError, setNameError] = useState<string>();
  const { data: product } = useSuspenseQuery(productOptions(id ?? ''));
  const updateMutation = useUpdateProduct(id ?? '');

  const handleSubmit = async (data: ProductFormData) => {
    const request = {
      name: data.name,
      calories: data.caloriesPer100g,
      protein: data.proteinPer100g,
      carbs: data.carbsPer100g,
      fat: data.fatPer100g,
      fiber: data.fiberPer100g ?? null,
      defaultUnit: data.defaultUnit,
      densityGramsPerMl: data.densityGramsPerMl ?? null,
      gramPerPiece: data.gramPerPiece ?? null,
      // null keeps the current visibility — only the creator may change it.
      visibility: product?.isOwner ? data.visibility : null,
    };
    setNameError(undefined);
    try {
      await updateMutation.mutateAsync(request);
    } catch (error) {
      if (isNameTaken(error)) setNameError('product_form.name_taken');
      else toast.error(t(saveErrorKey(error, 'product_form.update_error')));
      return;
    }
    toast.success(t('product_form.update_success'));
    // As in ProductCreate: the form must not stay open for a second save while the product page loads.
    forgetUnsavedInput();
    void navigate(`/diet-planner/products/${id ?? ''}`, { flushSync: true });
  };

  if (!product) {
    return (
      <PageContainer>
        <PageHeader title={t('products.title')} />
        <EmptyState
          icon={Package}
          title={t('product_detail.not_found')}
          action={{ label: t('product_detail.back'), href: '/diet-planner/products' }}
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer className="animate-fade-in-up">
      <PageHeader
        title={t('product_form.edit_title')}
        subtitle={t('product_form.update_subtitle', { name: product.name })}
        breadcrumb={[
          { label: t('products.title'), href: '/diet-planner/products' },
          { label: product.name, href: `/diet-planner/products/${id ?? ''}` },
          { label: t('product_form.edit_title') },
        ]}
      />

      <ProductForm
        defaultValues={{
          name: product.name,
          caloriesPer100g: product.caloriesPer100g ?? 0,
          proteinPer100g: product.proteinPer100g ?? 0,
          carbsPer100g: product.carbsPer100g ?? 0,
          fatPer100g: product.fatPer100g ?? 0,
          fiberPer100g: product.fiberPer100g ?? undefined,
          defaultUnit: product.defaultUnit,
          densityGramsPerMl: product.densityGramsPerMl ?? undefined,
          gramPerPiece: product.gramPerPiece ?? undefined,
          visibility: toVisibility(product.visibility),
        }}
        canChangeVisibility={product.isOwner}
        nameError={nameError && t(nameError)}
        onSubmit={handleSubmit}
        isSubmitting={updateMutation.isPending}
        submitLabel={t('product_form.update_btn')}
      />
    </PageContainer>
  );
}
