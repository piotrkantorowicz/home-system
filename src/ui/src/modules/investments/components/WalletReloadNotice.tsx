import { Banner } from '@shared/components/ui';
import { useTranslation } from 'react-i18next';

import type { WalletInstitution, WalletKind, WalletVisibility } from '../types';

/**
 * `changed`: somebody else's change (409). `changedSinceOpen`: a 409 after a save that got no
 * answer, so the change may be the person's own. `forbidden`: the save was not allowed (403, 404).
 */
export type ReloadState = { cause: 'changed' | 'changedSinceOpen' | 'forbidden' } & (
  | { state: 'loading'; retry: boolean }
  | { state: 'failed' }
  | { state: 'unavailable' }
  | { state: 'shown'; alreadySaved: boolean; archived: boolean; visibilityLost: boolean }
);

/** What the person typed and the form no longer shows. */
export interface UnsavedValues {
  name?: string;
  institution?: WalletInstitution;
  kind?: WalletKind;
  visibility?: WalletVisibility;
}

export interface WalletReloadNoticeProps {
  reload: ReloadState;
  unsaved: UnsavedValues;
  onRetry: () => void;
}

const INTRO = {
  changed: 'conflict_intro',
  changedSinceOpen: 'changed_since_open_intro',
  forbidden: 'refused_intro',
} as const;

/** What happened to a refused save, and what the fields show now. */
export function WalletReloadNotice({ reload, unsaved, onRetry }: WalletReloadNoticeProps) {
  const { t } = useTranslation('investments');
  const retrying = reload.state === 'loading' && reload.retry;
  // A retry keeps the failed text and its button, so the focus stays on the button.
  const failed = reload.state === 'failed' || retrying;
  // The wallet holding what was sent is all that is known then: not who saved it.
  const already = reload.state === 'shown' && reload.alreadySaved;
  const sentences =
    reload.state === 'unavailable'
      ? [t('wallet_unavailable')]
      : [
          already ? t('already_saved') : t(INTRO[reload.cause]),
          failed ? t('reload_error') : null,
          reload.state === 'loading' && !retrying ? t('reload_loading') : null,
          reload.state === 'shown' && !already ? t('reload_shown') : null,
          reload.state === 'shown' && reload.archived ? t('now_archived') : null,
          reload.state === 'shown' && reload.visibilityLost ? t('visibility_right_lost') : null,
        ];

  return (
    <Banner
      variant="error"
      {...(failed ? { onRetry, retryLabel: t('retry'), retryBusy: retrying } : {})}
    >
      <p>{sentences.filter(Boolean).join(' ')}</p>
      {unsaved.name !== undefined && <p>{t('unsaved_name', { name: unsaved.name })}</p>}
      {unsaved.institution !== undefined && (
        <p>{t('unsaved_institution', { institution: t(`institution_${unsaved.institution}`) })}</p>
      )}
      {unsaved.kind !== undefined && (
        <p>{t('unsaved_kind', { kind: t(`kind_${unsaved.kind}`) })}</p>
      )}
      {unsaved.visibility !== undefined && (
        <p>{t('unsaved_visibility', { visibility: t(`visibility_${unsaved.visibility}`) })}</p>
      )}
    </Banner>
  );
}
