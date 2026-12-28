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
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { useHouseholdMutation } from '../api/queries';
import { errorKey } from '../utils/errorKey';

interface ConvertMemberDialogProps {
  householdId: string;
  member: { personId: string; displayName: string; pendingEmail: string | null };
  onClose: () => void;
}

export function ConvertMemberDialog({ householdId, member, onClose }: ConvertMemberDialogProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('household');
  const mutation = useHouseholdMutation();
  const toast = useToast();
  const schema = z.object({
    email: z.email(t('email_invalid')).max(320, t('email_invalid')),
  });
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: member.pendingEmail ?? '' },
  });
  const unchanged = useWatch({ control, name: 'email' }) === member.pendingEmail;

  return (
    <Dialog
      open
      unsaved={isDirty && !mutation.isPending}
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        aria-describedby="convert-member-description"
      >
        <DialogTitle>{t('convert_person', { name: member.displayName })}</DialogTitle>
        <DialogDescription id="convert-member-description">{t('convert_hint')}</DialogDescription>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            void handleSubmit(({ email }) => {
              mutation.mutate(
                {
                  kind: 'convert',
                  id: householdId,
                  personId: member.personId,
                  email,
                },
                {
                  onSuccess: () => {
                    toast.success(t('convert_saved'));
                    onClose();
                  },
                },
              );
            })(event);
          }}
        >
          <Field id="member-email" label={t('email')} error={errors.email?.message}>
            <Input
              id="member-email"
              {...register('email')}
              type="email"
              aria-invalid={!!errors.email}
              {...(errors.email ? { 'aria-describedby': 'member-email-error' } : {})}
            />
          </Field>
          {mutation.isError && <Banner variant="error">{t(errorKey(mutation.error))}</Banner>}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={mutation.isPending}>
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={mutation.isPending || unchanged}>
              {t(mutation.isPending ? 'saving' : 'save_name')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
