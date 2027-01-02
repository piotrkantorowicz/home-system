import { zodResolver } from '@hookform/resolvers/zod';
import {
  Banner,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { cn } from '@shared/lib/utils';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorStatus } from '../api/client';
import { useCategoryMutation } from '../api/queries';
import { CATEGORY_COLOURS, CATEGORY_ICONS, categoryColour, isBuiltIn } from '../lib/categories';
import { categoryErrorKey } from '../lib/categoryErrors';

import type { Category } from '../types';

const MAX_NAME = 40;
const CHOICE =
  'border-border has-checked:border-primary has-checked:ring-primary has-focus-visible:ring-ring grid size-11 cursor-pointer place-items-center rounded-lg border-2 has-checked:ring-1 forced-colors:has-checked:border-[Highlight] has-focus-visible:ring-2 has-focus-visible:ring-offset-2';

interface CategoryFormDialogProps {
  /** Present when changing a category; absent when adding one. */
  category?: Category;
  onClose: () => void;
}

export function CategoryFormDialog({ category: latest, onClose }: CategoryFormDialogProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('budget');
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useCategoryMutation();
  const [category, setCategory] = useState(latest);
  // Without a name of its own, a built-in category shows the translated one.
  const standardName =
    category && isBuiltIn(category.code) ? t(`categories.${category.code}`) : undefined;
  const schema = z.object({
    name: z
      .string()
      .trim()
      .min(standardName === undefined ? 1 : 0, t('name_required'))
      .max(MAX_NAME, t('category_name_limit')),
    icon: z.string(),
    colour: z.string(),
  });
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: category?.name ?? '',
      icon: category?.icon ?? 'receipt',
      colour: category?.colour ?? 'grey',
    },
  });
  const colour = useWatch({ control, name: 'colour' });
  const problemKey = categoryErrorKey(mutation.error);
  const nameTaken = problemKey === 'category_name_taken';
  const nameError = errors.name?.message ?? (nameTaken ? t('category_name_taken') : undefined);
  const conflict = errorStatus(mutation.error) === 409;
  // As in EnvelopeFormDialog: only a refused save moves on to the version that somebody else saved.
  if (conflict && latest?.revision !== category?.revision) setCategory(latest);

  return (
    <Dialog
      open
      unsaved={isDirty && !mutation.isPending}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent aria-describedby="category-description">
        <DialogTitle>{t(category ? 'edit_category' : 'new_category')}</DialogTitle>
        <DialogDescription id="category-description">{t('category_seen_by_all')}</DialogDescription>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            void handleSubmit((input) => {
              mutation.mutate(
                category
                  ? {
                      kind: 'update',
                      code: category.code,
                      expectedRevision: Number(category.revision),
                      input,
                    }
                  : { kind: 'create', input },
                {
                  onSuccess: () => {
                    toast.success(t(category ? 'category_saved' : 'category_created'));
                    onClose();
                  },
                },
              );
            })(event);
          }}
        >
          <Field
            id="category-name"
            label={t('name')}
            hint={standardName && t('category_name_hint', { name: standardName })}
            error={nameError}
          >
            <Input
              id="category-name"
              {...register('name')}
              maxLength={MAX_NAME}
              placeholder={standardName}
              autoComplete="off"
              aria-invalid={!!nameError}
            />
          </Field>
          <fieldset>
            <legend className="text-label text-text-2 mb-1.5 font-semibold">{t('icon')}</legend>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(CATEGORY_ICONS).map(([icon, Icon]) => (
                <label
                  key={icon}
                  title={t(`category_icons.${icon}`)}
                  className={cn(CHOICE, categoryColour(colour).tile)}
                >
                  <input type="radio" value={icon} className="sr-only" {...register('icon')} />
                  <Icon aria-hidden="true" className="size-5" />
                  <span className="sr-only">{t(`category_icons.${icon}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="text-label text-text-2 mb-1.5 font-semibold">{t('colour')}</legend>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(CATEGORY_COLOURS).map(([name, { fill }]) => (
                <label key={name} title={t(`category_colours.${name}`)} className={CHOICE}>
                  <input type="radio" value={name} className="sr-only" {...register('colour')} />
                  <span
                    aria-hidden="true"
                    className={cn('size-6 rounded-full forced-color-adjust-none', fill)}
                  />
                  <span className="sr-only">{t(`category_colours.${name}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {mutation.isError && !nameTaken && (
            <Banner variant="error">
              {problemKey
                ? t(problemKey)
                : conflict
                  ? t('category_conflict')
                  : saveErrorText(mutation.error, t('save_error'))}
            </Banner>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? t('saving') : t('save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
