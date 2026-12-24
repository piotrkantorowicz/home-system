import { zodResolver } from '@hookform/resolvers/zod';
import {
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  Field,
  Input,
  Select,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { useHouseholdMutation } from '../api/queries';
import { HOUSEHOLD_ROLES } from '../types';

type AddMode = 'invite' | 'managed';
interface AddMemberDialogProps {
  id: string;
  /** Without it the dialog offers only the managed member form. */
  canInvite: boolean;
  onClose: () => void;
}

export function AddMemberDialog({ id, canInvite, onClose }: AddMemberDialogProps) {
  const { t } = useTranslation('household');
  const [mode, setMode] = useState<AddMode>(canInvite ? 'invite' : 'managed');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto" aria-describedby="add-description">
        <DialogTitle>{t(canInvite ? 'add_member' : 'add_managed_title')}</DialogTitle>
        <DialogDescription id="add-description">
          {t(canInvite ? 'add_description' : 'managed_hint')}
        </DialogDescription>
        {canInvite ? (
          <>
            <div role="tablist" aria-label={t('add_method')} className="flex flex-wrap gap-2">
              {(['invite', 'managed'] as const).map((value, index, modes) => (
                <Button
                  key={value}
                  type="button"
                  role="tab"
                  id={`tab-${value}`}
                  aria-controls={`panel-${value}`}
                  aria-selected={mode === value}
                  tabIndex={mode === value ? 0 : -1}
                  variant={mode === value ? 'secondary' : 'ghost'}
                  size="sm"
                  onClick={() => {
                    setMode(value);
                  }}
                  onKeyDown={(event) => {
                    const next =
                      event.key === 'ArrowRight'
                        ? modes[(index + 1) % modes.length]
                        : event.key === 'ArrowLeft'
                          ? modes[(index + modes.length - 1) % modes.length]
                          : event.key === 'Home'
                            ? modes[0]
                            : event.key === 'End'
                              ? modes[1]
                              : undefined;
                    if (next) {
                      event.preventDefault();
                      setMode(next);
                      document.getElementById(`tab-${next}`)?.focus();
                    }
                  }}
                >
                  {t(value)}
                </Button>
              ))}
            </div>
            <div role="tabpanel" id={`panel-${mode}`} aria-labelledby={`tab-${mode}`}>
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
    role: z.enum(['Owner', 'Adult', 'Child', 'Guest']),
  });
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      value: '',
      role: mode === 'managed' ? ('Child' as const) : ('Adult' as const),
    },
  });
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
          {HOUSEHOLD_ROLES.map((role) => (
            <option key={role} value={role}>
              {t(`roles.${role}`)}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-muted-foreground text-xs">{t('role_hint')}</p>
      {mutation.isError && <Banner variant="error">{t('save_error')}</Banner>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {t(mutation.isPending ? 'saving' : mode === 'invite' ? 'invite_action' : 'add_member')}
        </Button>
      </div>
    </form>
  );
}
