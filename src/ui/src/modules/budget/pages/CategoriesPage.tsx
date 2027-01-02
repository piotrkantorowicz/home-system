import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Banner, Button, PageContainer, PageHeader } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';
import { useCategoryMutation } from '../api/queries';
import { CategoryFormDialog } from '../components/CategoryFormDialog';
import { CategoryRow } from '../components/CategoryRow';
import { useBudgetAccess } from '../hooks/useBudgetAccess';
import { useCategories } from '../hooks/useCategories';
import { categoryErrorKey } from '../lib/categoryErrors';

import type { Category } from '../types';

export default function CategoriesPage() {
  const { t } = useTranslation('budget');
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const { query, name } = useCategories();
  const mutation = useCategoryMutation();
  const adult = useBudgetAccess().level === 'adult';
  const [editing, setEditing] = useState<Category | 'new' | null>(null);

  const categories = query.isError ? [] : (query.data ?? []);
  const active = categories.filter((c) => !c.isArchived);
  const archived = categories.filter((c) => c.isArchived);
  const problemKey = categoryErrorKey(mutation.error);

  const toggleArchive = (category: Category) => {
    mutation.mutate(
      {
        kind: category.isArchived ? 'restore' : 'archive',
        code: category.code,
        expectedRevision: Number(category.revision),
      },
      {
        onSuccess: () => {
          toast.success(t(category.isArchived ? 'category_restored' : 'category_archived'));
        },
      },
    );
  };

  const renderRow = (category: Category) => (
    <CategoryRow
      key={category.code}
      category={category}
      name={name(category.code)}
      canChange={adult}
      busy={mutation.isPending}
      onEdit={() => {
        setEditing(category);
      }}
      onToggleArchive={() => {
        toggleArchive(category);
      }}
    />
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('categories_title')}
        subtitle={t('categories_subtitle')}
        actions={
          adult && (
            <Button
              size="xl"
              onClick={() => {
                setEditing('new');
              }}
            >
              <Plus className="size-4" />
              {t('new_category')}
            </Button>
          )
        }
      />
      <div className="space-y-8">
        {mutation.isError && (
          <Banner variant="error">
            {problemKey
              ? t(problemKey)
              : errorStatus(mutation.error) === 409
                ? t('category_list_conflict')
                : saveErrorText(mutation.error, t('save_error'))}
          </Banner>
        )}
        {query.isPending && !loadFailed(query) && <p role="status">{t('loading')}</p>}
        <LoadError queries={[query]} />
        {active.length > 0 && (
          <ul
            aria-label={t('categories_title')}
            className="bg-card divide-border divide-y overflow-hidden rounded-lg border"
          >
            {active.map(renderRow)}
          </ul>
        )}
        {archived.length > 0 && (
          <details className="bg-card rounded-lg border">
            <summary className="cursor-pointer rounded-lg p-4 font-semibold">
              {t('archived')} · {archived.length}
            </summary>
            <ul className="divide-border divide-y border-t">{archived.map(renderRow)}</ul>
          </details>
        )}
      </div>

      {editing && (
        <CategoryFormDialog
          {...(editing === 'new'
            ? {}
            : { category: categories.find((c) => c.code === editing.code) ?? editing })}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </PageContainer>
  );
}
