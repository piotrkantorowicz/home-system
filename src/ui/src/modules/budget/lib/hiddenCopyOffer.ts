import type { SummaryScope } from '../api/queries';

const STORAGE_PREFIX = 'home-system-budget-copy-offer-hidden:';

/** One offer to copy limits: whose screen it is on, and the household, month and view it is made for. */
interface CopyOffer {
  personId: string | null;
  householdId: string | null;
  month: string;
  scope: SummaryScope;
  owner: string | null;
}

function storageKey({ personId, householdId, month, scope, owner }: CopyOffer): string | null {
  if (!personId || !householdId) return null;
  return `${STORAGE_PREFIX}${personId}:${householdId}:${month}:${scope}:${owner ?? ''}`;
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
