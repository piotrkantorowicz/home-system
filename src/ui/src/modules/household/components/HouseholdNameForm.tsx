import { zodResolver } from '@hookform/resolvers/zod';
import { Banner, Button, Field, Input } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { cn } from '@shared/lib/utils';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { useHouseholdMutation } from '../api/queries';
import { errorKey } from '../utils/errorKey';

interface HouseholdNameFormProps {
  household?: { id: string; name: string };
}

export function HouseholdNameForm({ household }: HouseholdNameFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('household');
  const mutation = useHouseholdMutation();
  const toast = useToast();
  const schema = z.object({
    name: z.string().trim().min(1, t('required')).max(120, t('name_limit')),
  });
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { name: household?.name ?? t('suggested_name') },
  });
  // An unchanged name is not a change: Save stays disabled until the trimmed value differs.
  const name = watch('name').trim();
  const unchanged = household?.name === name;
  // Another member can rename the household behind this form. The old name in the field was then not typed here.
  const [untouchedName, setUntouchedName] = useState(household?.name);
  const typed = household ? !unchanged && name !== untouchedName : isDirty;
  useUnsavedInput(typed && !mutation.isPending);
  return (
    <form
      className={cn(household ? 'flex flex-wrap items-start gap-3' : 'space-y-4')}
      noValidate
      onSubmit={(event) => {
        void handleSubmit((data) => {
          mutation.mutate(
            household ? { kind: 'rename', id: household.id, ...data } : { kind: 'create', ...data },
            {
              onSuccess: () => {
                if (!household) return;
                setUntouchedName(data.name);
                toast.success(t('saved'));
              },
            },
          );
        })(event);
      }}
    >
      <Field
        className={household ? 'min-w-0 flex-1' : undefined}
        id="household-name"
        label={t('name')}
        error={errors.name?.message}
        hint={household ? undefined : t('rename_later')}
      >
        <Input
          id="household-name"
          {...register('name')}
          maxLength={120}
          aria-invalid={!!errors.name}
        />
      </Field>
      {mutation.isError && (
        <Banner variant="error" className="basis-full">
          {t(errorKey(mutation.error, household ? 'rename_error' : 'save_error'))}
        </Banner>
      )}
      <Button
        type="submit"
        className={household ? 'mt-7' : undefined}
        disabled={mutation.isPending || unchanged}
      >
        {t(mutation.isPending ? 'saving' : household ? 'save_name' : 'start')}
      </Button>
    </form>
  );
}
