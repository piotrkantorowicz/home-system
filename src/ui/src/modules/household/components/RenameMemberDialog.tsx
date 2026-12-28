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

interface RenameMemberDialogProps {
  householdId: string;
  member: { personId: string; displayName: string };
  onClose: () => void;
}

export function RenameMemberDialog({ householdId, member, onClose }: RenameMemberDialogProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('household');
  const mutation = useHouseholdMutation();
  const toast = useToast();
  const schema = z.object({
    displayName: z.string().trim().min(1, t('required')).max(200, t('name_limit')),
  });
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { displayName: member.displayName },
  });
  const unchanged = useWatch({ control, name: 'displayName' }).trim() === member.displayName;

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
        aria-describedby="rename-member-description"
      >
        <DialogTitle>{t('rename_person', { name: member.displayName })}</DialogTitle>
        <DialogDescription id="rename-member-description">
          {t('rename_member_hint')}
        </DialogDescription>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            void handleSubmit(({ displayName }) => {
              mutation.mutate(
                {
                  kind: 'rename-member',
                  id: householdId,
                  personId: member.personId,
                  displayName,
                },
                {
                  onSuccess: () => {
                    toast.success(t('member_renamed'));
                    onClose();
                  },
                },
              );
            })(event);
          }}
        >
          <Field
            id="member-display-name"
            label={t('display_name')}
            error={errors.displayName?.message}
          >
            <Input
              id="member-display-name"
              {...register('displayName')}
              maxLength={200}
              aria-invalid={!!errors.displayName}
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
