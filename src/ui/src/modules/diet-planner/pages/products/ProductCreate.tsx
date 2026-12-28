import { useCreateProduct } from '@modules/diet-planner/api/hooks/useProducts';
import { isNameTaken } from '@modules/diet-planner/utils/isNameTaken';
import { saveErrorKey } from '@shared/api/httpError';
import { PageContainer, PageHeader } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { forgetUnsavedInput } from '@shared/lib/leaveGuard';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { ProductForm, type ProductFormData } from '../../components/products/ProductForm';

export default function ProductCreate() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const [nameError, setNameError] = useState<string>();
  const createMutation = useCreateProduct();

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
      visibility: data.visibility,
    };
    setNameError(undefined);
    try {
      await createMutation.mutateAsync(request);
    } catch (error) {
      if (isNameTaken(error)) setNameError('product_form.name_taken');
      else toast.error(t(saveErrorKey(error, 'product_form.create_error')));
      return;
    }
    toast.success(t('product_form.create_success'));
    // Not a transition: that would keep this form on screen, open for a second save, while the list loads.
    forgetUnsavedInput();
    void navigate('/diet-planner/products', { flushSync: true });
  };

  return (
    <PageContainer className="animate-fade-in-up">
      <PageHeader
        title={t('product_form.create_title')}
        subtitle={t('product_form.create_subtitle')}
        breadcrumb={[
          { label: t('products.title'), href: '/diet-planner/products' },
          { label: t('product_form.create_title') },
        ]}
      />

      <ProductForm
        nameError={nameError && t(nameError)}
        onSubmit={handleSubmit}
        isSubmitting={createMutation.isPending}
        submitLabel={t('product_form.create_btn')}
      />
    </PageContainer>
  );
}
