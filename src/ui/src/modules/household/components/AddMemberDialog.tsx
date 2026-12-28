import { zodResolver } from '@hookform/resolvers/zod';
import {
  Banner,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogDescription,
  Field,
  Input,
  SegmentedControl,
  Select,
  tabPanelProps,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { useHouseholdMutation } from '../api/queries';
import { NON_OWNER_ROLES } from '../types';
import { errorKey } from '../utils/errorKey';

import type * as React from 'react';

type AddMode = 'invite' | 'managed';
interface AddMemberDialogProps {
  id: string;
  /** Without it the dialog offers only the managed member form. */
  canInvite: boolean;
  /** Gets the focus when adding somebody removed the button that opened the dialog. */
  fallbackFocus: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}

export function AddMemberDialog({ id, canInvite, fallbackFocus, onClose }: AddMemberDialogProps) {
  const { t } = useTranslation('household');
  const [mode, setMode] = useState<AddMode>(canInvite ? 'invite' : 'managed');
  const tabsId = useId();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        aria-describedby="add-description"
        fallbackFocus={fallbackFocus}
      >
        <DialogTitle>{t(canInvite ? 'add_member' : 'add_managed_title')}</DialogTitle>
        <DialogDescription id="add-description">
          {t(canInvite ? 'add_description' : 'managed_hint')}
        </DialogDescription>
        {canInvite ? (
          <>
            <SegmentedControl<AddMode>
              tabsId={tabsId}
              label={t('add_method')}
              className="justify-self-start"
              options={(['invite', 'managed'] as const).map((value) => ({
                value,
                label: t(value),
              }))}
              value={mode}
              onChange={setMode}
            />
            <div {...tabPanelProps(tabsId, mode)}>
              <AddMemberForm key={mode} mode={mode} id={id} onClose={onClose} />
            </div>
          </>
        ) : (
          <AddMemberForm mode="managed" id={id} hideHint onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface AddMemberFormProps {
  mode: AddMode;
  id: string;
  hideHint?: boolean;
  onClose: () => void;
}

function AddMemberForm({ mode, id, hideHint = false, onClose }: AddMemberFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('household');
  const toast = useToast();
  const mutation = useHouseholdMutation();
  const schema = z.object({
    value:
      mode === 'invite'
        ? z.email(t('email_invalid'))
        : z.string().trim().min(1, t('required')).max(200, t('name_limit')),
    role: z.enum(NON_OWNER_ROLES),
  });
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      value: '',
      role: mode === 'managed' ? ('Child' as const) : ('Adult' as const),
    },
  });
  useUnsavedInput(isDirty && !mutation.isPending);
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => {
        void handleSubmit(({ value, role }) => {
          const action =
            mode === 'managed'
              ? { kind: mode, id, displayName: value, role }
              : { kind: mode, id, email: value, role };
          mutation.mutate(action, {
            onSuccess: () => {
              toast.success(t(mode === 'managed' ? 'member_added' : 'invitation_created'));
              onClose();
            },
          });
        })(event);
      }}
    >
      {!hideHint && <p className="text-text-2 text-sm">{t(`${mode}_hint`)}</p>}
      <Field
        id="member-value"
        label={t(mode === 'invite' ? 'email' : 'display_name')}
        error={errors.value?.message}
      >
        <Input
          id="member-value"
          {...register('value')}
          type={mode === 'invite' ? 'email' : 'text'}
          aria-invalid={!!errors.value}
        />
      </Field>
      <Field id="member-role" label={t('role')}>
        <Select id="member-role" {...register('role')}>
          {NON_OWNER_ROLES.map((role) => (
            <option key={role} value={role}>
              {t(`roles.${role}`)}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-muted-foreground text-xs">{t('role_hint')}</p>
      {mutation.isError && <Banner variant="error">{t(errorKey(mutation.error))}</Banner>}
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button type="button" variant="ghost">
            {t('cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={mutation.isPending}>
          {t(mutation.isPending ? 'saving' : mode === 'invite' ? 'invite_action' : 'add_member')}
        </Button>
      </div>
    </form>
  );
}
