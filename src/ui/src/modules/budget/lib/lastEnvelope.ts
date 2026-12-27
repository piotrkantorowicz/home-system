const STORAGE_PREFIX = 'home-system-budget-envelope:';

/**
 * The envelope a person used last on this device, for an expense or an import. Kept per person,
 * because a device can be shared. The envelope may be archived or gone by now: look it up first.
 */
export function readLastEnvelope(personId: string | null | undefined): string | null {
  if (!personId) return null;
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + personId);
  } catch {
    // Storage is blocked: the form starts with its usual envelope.
    return null;
  }
}

export function rememberEnvelope(personId: string | null | undefined, accountId: string): void {
  if (!personId) return;
  try {
    window.localStorage.setItem(STORAGE_PREFIX + personId, accountId);
  } catch {
    // Storage is blocked or full: only the convenience is lost.
  }
}
