import { zodResolver } from '@hookform/resolvers/zod';
import { useHousehold } from '@modules/household';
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
  Select,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorCode, errorStatus } from '../api/client';
import { useLoadWallet, useWalletMutation } from '../api/queries';
import {
  WALLET_CURRENCIES,
  WALLET_INSTITUTIONS,
  WALLET_KINDS,
  WALLET_VISIBILITIES,
} from '../types';

import { WalletReloadNotice } from './WalletReloadNotice';

import type { ReloadState, UnsavedValues } from './WalletReloadNotice';
import type { NewWallet, Wallet, WalletInstitution, WalletKind, WalletVisibility } from '../types';

export interface WalletFormDialogProps {
  /** Present when editing; absent when creating. */
  wallet?: Wallet;
  onClose: () => void;
}

const NAME_MAX = 80;

/** What an edit sends, besides the version. */
type SentValues = Pick<NewWallet, 'name' | 'institution' | 'kind' | 'visibility'>;

/** When what opened the form is gone with the wallet, the focus has nowhere to go back to. */
function focusHeadingIfFocusIsLost() {
  if (document.activeElement !== document.body) return;
  const heading = document.querySelector<HTMLElement>('h1');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
}

/** Add or edit a wallet. Owner and currency are fixed once the wallet exists. */
export function WalletFormDialog({ wallet, onClose }: WalletFormDialogProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('investments');
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useWalletMutation();
  const loadWallet = useLoadWallet();
  // The values on screen and the version that goes with them. A refetch behind the form must not
  // swap one without the other, so `wallet` is read once and replaced only in `showCurrent`.
  const [shown, setShown] = useState(wallet);
  const [reload, setReload] = useState<ReloadState | null>(null);
  const [unsaved, setUnsaved] = useState<UnsavedValues>({});
  // A save that got no answer may have been applied, so a later conflict may be with itself.
  const [answerLost, setAnswerLost] = useState(false);
  const { members, myPersonId, myRole } = useHousehold();
  const adult = myRole === 'Owner' || myRole === 'Adult';
  const editing = shown !== undefined;
  // Only adults share. A wallet a child shared earlier keeps that choice until they make it private.
  const visibilities = WALLET_VISIBILITIES.filter(
    (value) => adult || value === 'Private' || value === shown?.visibility,
  );
  const visibilityLocked = editing && !shown.canChangeVisibility;
  // Without the current values there is nothing safe to save.
  const blocked = reload !== null && reload.state !== 'shown';
  // Adults may add a wallet for themselves or a managed member; never in another adult's name.
  const owners = members.filter((m) => m.personId === myPersonId || (adult && m.isManaged));
  const schema = z.object({
    name: z.string().trim().min(1, t('name_required')).max(NAME_MAX, t('name_limit')),
    institution: z.enum(WALLET_INSTITUTIONS),
    kind: z.enum(WALLET_KINDS),
    currency: z.enum(WALLET_CURRENCIES),
    visibility: z.enum(WALLET_VISIBILITIES),
    ownerPersonId: z.string(),
  });
  type FormValues = z.infer<typeof schema>;
  const valuesOf = (source: Wallet | undefined): FormValues => ({
    name: source?.name ?? '',
    institution: (source?.institution ?? 'XTB') as FormValues['institution'],
    kind: (source?.kind ?? 'Brokerage') as FormValues['kind'],
    currency: (source?.currency ?? 'PLN') as FormValues['currency'],
    visibility: (source?.visibility ?? (adult ? 'Shared' : 'Private')) as FormValues['visibility'],
    ownerPersonId: source?.ownerPersonId ?? myPersonId ?? '',
  });
  const {
    register,
    handleSubmit,
    control,
    getValues,
    reset,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: valuesOf(shown),
  });
  const visibility = useWatch({ control, name: 'visibility' });
  const nameTaken = errorCode(mutation.error) === 'investments.duplicate_wallet_name';
  const nameError = errors.name?.message ?? (nameTaken ? t('name_taken') : undefined);
  // A disabled field registered with react-hook-form submits as undefined, so fixed fields are
  // shown unregistered; their values stay in the form from defaultValues.
  const fixed = (name: keyof z.infer<typeof schema>) =>
    editing ? { disabled: true, defaultValue: getValues(name) } : register(name);
  const ownerName = (personId: string, fallback: string) =>
    personId === myPersonId
      ? t('you')
      : (members.find((m) => m.personId === personId)?.displayName ?? fallback);

  // What the person typed that the form is about to stop showing. Read when the answer is there, so
  // that text typed while loading counts too.
  const keepUnsaved = (before: Wallet, current?: Wallet) => {
    const typed = getValues();
    const typedName = typed.name.trim();
    setUnsaved((previous) => {
      // An emptied field is not a name of the person's: what was named before stays.
      const name = typedName && typedName !== before.name ? typedName : previous.name;
      const choice: WalletVisibility | undefined =
        typed.visibility !== before.visibility ? typed.visibility : previous.visibility;
      const institution: WalletInstitution | undefined =
        typed.institution !== before.institution ? typed.institution : previous.institution;
      const kind: WalletKind | undefined = typed.kind !== before.kind ? typed.kind : previous.kind;
      return {
        ...(name && name !== current?.name ? { name } : {}),
        ...(institution && institution !== current?.institution ? { institution } : {}),
        ...(kind && kind !== current?.kind ? { kind } : {}),
        ...(choice && choice !== current?.visibility ? { visibility: choice } : {}),
      };
    });
  };

  /** Replaces the fields and the version with what the server has now, after it refused a save. */
  const showCurrent = (
    before: Wallet,
    cause: ReloadState['cause'],
    sent: SentValues,
    retry = false,
  ) => {
    setReload({ state: 'loading', cause, retry });
    void loadWallet(before.id).then(
      (current) => {
        keepUnsaved(before, current);
        reset(valuesOf(current));
        setShown(current);
        setAnswerLost(false);
        setReload({
          state: 'shown',
          cause,
          alreadySaved:
            current.name === sent.name &&
            current.institution === sent.institution &&
            current.kind === sent.kind &&
            current.visibility === sent.visibility,
          archived: current.isArchived && !before.isArchived,
          visibilityLost: before.canChangeVisibility && !current.canChangeVisibility,
        });
      },
      (error: unknown) => {
        const status = errorStatus(error);
        if (status === 403 || status === 404) {
          keepUnsaved(before);
          setReload({ state: 'unavailable', cause });
        } else {
          setReload({ state: 'failed', cause });
        }
      },
    );
  };

  const save = (data: FormValues) => {
    if (blocked) return;
    if (!shown) {
      void mutation.mutateAsync({ kind: 'create', wallet: data }).then(
        () => {
          toast.success(t('wallet_created'));
          onClose();
        },
        // The dialog shows `mutation.error`.
        () => undefined,
      );
      return;
    }
    const sent = {
      name: data.name,
      institution: data.institution,
      kind: data.kind,
      visibility: visibilityLocked ? (shown.visibility as WalletVisibility) : data.visibility,
    };
    void mutation
      .mutateAsync({ kind: 'update', id: shown.id, values: sent, version: Number(shown.version) })
      .then(
        () => {
          toast.success(t('wallet_saved'));
          onClose();
        },
        (error: unknown) => {
          const status = errorStatus(error);
          if (status === 409) {
            showCurrent(shown, answerLost ? 'changedSinceOpen' : 'changed', sent);
          }
          // Still readable, perhaps: the right to change the visibility may be what is gone.
          else if (status === 403) showCurrent(shown, 'forbidden', sent);
          else if (status === 404) {
            keepUnsaved(shown);
            setReload({ state: 'unavailable', cause: 'forbidden' });
          } else if (status === undefined || status >= 500) setAnswerLost(true);
        },
      );
  };

  return (
    <Dialog
      open
      unsaved={(isDirty || Object.keys(unsaved).length > 0) && !mutation.isPending}
      onOpenChange={(open) => {
        // A save that is on its way closes the dialog itself.
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent
        aria-describedby="wallet-description"
        // In a microtask: after the dialog has tried to give the focus back.
        onCloseAutoFocus={() => {
          queueMicrotask(focusHeadingIfFocusIsLost);
        }}
      >
        <DialogTitle>{editing ? t('edit_wallet') : t('add_wallet')}</DialogTitle>
        <DialogDescription id="wallet-description">
          {editing ? t('edit_wallet_description') : t('add_wallet_description')}
        </DialogDescription>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            void handleSubmit(save)(event);
          }}
        >
          <Field id="wallet-name" label={t('name')} error={nameError}>
            <Input
              id="wallet-name"
              {...register('name')}
              maxLength={NAME_MAX}
              aria-invalid={!!nameError}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="wallet-institution" label={t('institution')}>
              <Select id="wallet-institution" {...register('institution')}>
                {WALLET_INSTITUTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`institution_${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="wallet-kind" label={t('kind')}>
              <Select id="wallet-kind" {...register('kind')}>
                {WALLET_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {t(`kind_${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="wallet-currency" label={t('currency')}>
              <Select id="wallet-currency" {...fixed('currency')}>
                {WALLET_CURRENCIES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="wallet-owner" label={t('owner')}>
              <Select id="wallet-owner" {...fixed('ownerPersonId')}>
                {shown ? (
                  <option value={shown.ownerPersonId}>
                    {ownerName(shown.ownerPersonId, shown.ownerName)}
                  </option>
                ) : (
                  owners.map((m) => (
                    <option key={m.personId} value={m.personId}>
                      {ownerName(m.personId, m.displayName)}
                    </option>
                  ))
                )}
              </Select>
            </Field>
          </div>
          <Field id="wallet-visibility" label={t('wallet_visibility')}>
            <Select
              id="wallet-visibility"
              // Remounted on a new version: an unregistered field keeps its first default.
              key={visibilityLocked ? `fixed-${String(shown.version)}` : 'editable'}
              {...(visibilityLocked
                ? { disabled: true, defaultValue: shown.visibility }
                : register('visibility'))}
            >
              {visibilities.map((value) => (
                <option key={value} value={value}>
                  {t(`visibility_${value}`)}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-text-2 text-sm">
            {visibility === 'Private' ? t('privacy_private') : t('privacy_shared')}
          </p>
          {editing && <p className="text-muted-foreground text-meta">{t('fixed_fields_note')}</p>}
          {reload && (
            <WalletReloadNotice
              reload={reload}
              unsaved={unsaved}
              onRetry={() => {
                if (shown && mutation.variables?.kind === 'update')
                  showCurrent(shown, reload.cause, mutation.variables.values, true);
              }}
            />
          )}
          {mutation.isError &&
            !nameTaken &&
            // These three have the notice above.
            !(editing && [403, 404, 409].includes(errorStatus(mutation.error) ?? 0)) && (
              <Banner variant="error">{saveErrorText(mutation.error, t('save_error'))}</Banner>
            )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={mutation.isPending}>
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={mutation.isPending || blocked}>
              {mutation.isPending ? t('saving') : t('save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
