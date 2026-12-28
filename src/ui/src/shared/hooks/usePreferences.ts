import { markPreferenceChanged } from '@shared/lib/preferenceSync';
import { useEffect, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'home-system-prefs';

/** Colour palettes defined in `index.css` under `[data-palette]`. Keep in sync with the no-flash script in `index.html`. */
export const PALETTES = ['lime', 'lilac', 'peach', 'ocean'] as const;
export type Palette = (typeof PALETTES)[number];

export interface Preferences {
  energyUnit: 'kcal' | 'kJ';
  weightUnit: 'kg' | 'lb';
  volumeUnit: 'ml' | 'L' | 'oz';
  weekStart: 'monday' | 'sunday';
  thinSpaceThousands: boolean;
  palette: Palette;
}

const DEFAULTS: Preferences = {
  energyUnit: 'kcal',
  weightUnit: 'kg',
  volumeUnit: 'ml',
  weekStart: 'monday',
  thinSpaceThousands: true,
  palette: 'lime',
};

const ALLOWED: { [K in keyof Preferences]: readonly Preferences[K][] } = {
  energyUnit: ['kcal', 'kJ'],
  weightUnit: ['kg', 'lb'],
  volumeUnit: ['ml', 'L', 'oz'],
  weekStart: ['monday', 'sunday'],
  thinSpaceThousands: [true, false],
  palette: PALETTES,
};

/** The fields of a stored or received object that hold a value the app offers; the rest is left out. */
export function validPreferences(value: unknown): Partial<Preferences> {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, v]) =>
        Object.hasOwn(ALLOWED, key) &&
        (ALLOWED[key as keyof Preferences] as readonly unknown[]).includes(v),
    ),
  );
}

function read(): Preferences {
  if (typeof window === 'undefined') return DEFAULTS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    return { ...DEFAULTS, ...validPreferences(JSON.parse(raw)) };
  } catch {
    return DEFAULTS;
  }
}

// Single shared snapshot so every `usePreferences()` caller — page and the
// `usePreferenceEffects()` in the shell — reacts to the same state.
let snapshot: Preferences = read();
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Preferences {
  return snapshot;
}

/** Keeps values that were saved elsewhere. */
export function applyPreferences(values: Partial<Preferences>): void {
  snapshot = { ...snapshot, ...values };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // storage unavailable — keep the value in memory only
  }
  emit();
}

function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  applyPreferences({ [key]: value });
  markPreferenceChanged(key);
}

export function currentPreferences(): Preferences {
  return snapshot;
}

/** The values on this device that somebody chose: an untouched default is stored too, and does not count. */
export function chosenPreferences(): Partial<Preferences> {
  return Object.fromEntries(
    Object.entries(read()).filter(([key, v]) => v !== DEFAULTS[key as keyof Preferences]),
  );
}

export function forgetPreferences(): void {
  snapshot = { ...DEFAULTS };
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage unavailable — nothing was saved
  }
  emit();
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      snapshot = read();
      emit();
    }
  });
}

/**
 * User preferences (units, formats, palette), kept in localStorage and saved with the account.
 * Theme and language have their own stores.
 */
export function usePreferences() {
  const prefs = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  function set<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    setPreference(key, value);
  }

  return { prefs, set } as const;
}

/**
 * Applies the client preference that lives outside React state: the `data-palette` attribute on
 * the document root. Mount once, high in the tree (the app shell).
 */
export function usePreferenceEffects(): void {
  const { prefs } = usePreferences();

  useEffect(() => {
    document.documentElement.dataset.palette = prefs.palette;
  }, [prefs.palette]);
}

/** Test helper — reset the shared snapshot to defaults. */
export function __resetPreferences(): void {
  snapshot = { ...DEFAULTS };
  emit();
}
