// What the account copy of the preferences needs to know about the local one: whose it is, what has not
// been sent yet, and what differed when this device first met the account. No React and no imports of the
// stores, which all report their changes here.

export const PREFERENCE_FIELDS = [
  'language',
  'theme',
  'palette',
  'energyUnit',
  'weightUnit',
  'volumeUnit',
  'weekStart',
  'thinSpaceThousands',
] as const;
export type PreferenceField = (typeof PREFERENCE_FIELDS)[number];
export type PreferenceValue = string | boolean;
export type PreferenceValues = Partial<Record<PreferenceField, PreferenceValue>>;

export interface PreferenceDifference {
  field: PreferenceField;
  device: PreferenceValue;
  account: PreferenceValue;
}

export interface PreferenceSyncState {
  /** Subject of the account that the local copy belongs to. */
  owner: string;
  /** Whether this device has handed over the settings it had before they followed the account. */
  adopted: boolean;
  /** Fields changed here that the account does not have yet. */
  unsaved: PreferenceField[];
  /** What the account replaced on this device, until the person has answered the notice. */
  differences: PreferenceDifference[];
  /** The last try to send `unsaved` failed. */
  failed: boolean;
}

export const SYNC_STORAGE_KEY = 'home-system-prefs-sync';

const listeners = new Set<() => void>();
const changeListeners = new Set<() => void>();
let cached: { raw: string | null; state: PreferenceSyncState | null } = { raw: null, state: null };
// Where the browser gives no storage, the state lives until the page is closed.
let unstored: string | null = null;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(SYNC_STORAGE_KEY) ?? unstored;
  } catch {
    return unstored;
  }
}

function isField(value: unknown): value is PreferenceField {
  return PREFERENCE_FIELDS.some((field) => field === value);
}

function parse(raw: string | null): PreferenceSyncState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PreferenceSyncState> | null;
    if (typeof value?.owner !== 'string') return null;
    return {
      owner: value.owner,
      adopted: value.adopted === true,
      unsaved: Array.isArray(value.unsaved) ? value.unsaved.filter(isField) : [],
      differences: Array.isArray(value.differences) ? value.differences : [],
      failed: value.failed === true,
    };
  } catch {
    return null;
  }
}

/** The same object until the stored text changes, so that React can subscribe to it. */
export function readSyncState(): PreferenceSyncState | null {
  const raw = readRaw();
  if (raw !== cached.raw) cached = { raw, state: parse(raw) };
  return cached.state;
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function writeSyncState(state: PreferenceSyncState): void {
  const raw = JSON.stringify(state);
  try {
    window.localStorage.setItem(SYNC_STORAGE_KEY, raw);
    unstored = null;
  } catch {
    unstored = raw;
  }
  emit();
}

export function subscribeSyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called by a store when the person changes a preference here; not when a saved one is applied. */
export function markPreferenceChanged(field: PreferenceField): void {
  const state = readSyncState();
  // Nobody has claimed the local copy yet; the hand-over sends what it holds.
  if (!state) return;
  writeSyncState({
    ...state,
    unsaved: [...state.unsaved.filter((f) => f !== field), field],
    differences: state.differences.filter((d) => d.field !== field),
  });
  for (const listener of changeListeners) listener();
}

export function onPreferenceChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === SYNC_STORAGE_KEY) emit();
  });
}
