import { Banner } from '@shared/components/ui';
import { useTranslation } from 'react-i18next';

import type { WalletVisibility } from '../types';

/** `changed`: somebody else's change (409). `forbidden`: the save was not allowed (403, 404). */
export type ReloadState = { cause: 'changed' | 'forbidden' } & (
  | { state: 'loading'; retry: boolean }
  | { state: 'failed' }
  | { state: 'unavailable' }
  | { state: 'shown'; archived: boolean; visibilityLost: boolean }
);

/** What the person typed and the form no longer shows. */
export interface UnsavedValues {
  name?: string;
  visibility?: WalletVisibility;
}

export interface WalletReloadNoticeProps {
  reload: ReloadState;
  unsaved: UnsavedValues;
  onRetry: () => void;
}

/** Why the wallet was not saved, and what the fields show now. */
export function WalletReloadNotice({ reload, unsaved, onRetry }: WalletReloadNoticeProps) {
  const { t } = useTranslation('investments');
  const retrying = reload.state === 'loading' && reload.retry;
  // A retry keeps the failed text and its button, so the focus stays on the button.
  const failed = reload.state === 'failed' || retrying;
  const sentences =
    reload.state === 'unavailable'
      ? [t('wallet_unavailable')]
      : [
          t(reload.cause === 'changed' ? 'conflict_intro' : 'refused_intro'),
          failed ? t('reload_error') : null,
          reload.state === 'loading' && !retrying ? t('reload_loading') : null,
          reload.state === 'shown' ? t('reload_shown') : null,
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
      {unsaved.visibility !== undefined && (
        <p>{t('unsaved_visibility', { visibility: t(`visibility_${unsaved.visibility}`) })}</p>
      )}
    </Banner>
  );
}
