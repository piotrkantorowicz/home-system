import type { SummaryScope } from '../api/queries';

const STORAGE_PREFIX = 'home-system-budget-copy-offer-hidden:';

/** One offer to copy limits: whose screen it is on, the month, and the view it is made in. */
interface CopyOffer {
  personId: string | null;
  month: string;
  scope: SummaryScope;
  owner: string | null;
}

function storageKey({ personId, month, scope, owner }: CopyOffer): string | null {
  return personId && `${STORAGE_PREFIX}${personId}:${month}:${scope}:${owner ?? ''}`;
}

/** Whether the person hid this offer on this device. Kept per person, because a device can be shared. */
export function isCopyOfferHidden(offer: CopyOffer): boolean {
  const key = storageKey(offer);
  if (!key) return false;
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    // Storage is blocked: the offer is shown.
    return false;
  }
}

export function rememberHiddenCopyOffer(offer: CopyOffer): void {
  const key = storageKey(offer);
  if (!key) return;
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    // Storage is blocked or full: the offer comes back the next time the view opens.
  }
}
