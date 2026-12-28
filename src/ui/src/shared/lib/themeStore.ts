import { markPreferenceChanged } from './preferenceSync';

// Read by the no-flash script in `index.html` too.
const STORAGE_KEY = 'home-system-theme';

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** The theme kept on this device, or `null` when nobody has chosen one. */
export function storedTheme(): Theme | null {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return THEMES.find((theme) => theme === stored) ?? null;
}

export function getTheme(): Theme {
  return storedTheme() ?? 'system';
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Keeps a theme that was saved elsewhere. */
export function applyTheme(theme: Theme): void {
  window.localStorage.setItem(STORAGE_KEY, theme);
  emit();
}

/** The person picked a theme here. */
export function chooseTheme(theme: Theme): void {
  applyTheme(theme);
  markPreferenceChanged('theme');
}

export function forgetTheme(): void {
  window.localStorage.removeItem(STORAGE_KEY);
  emit();
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) emit();
  });
}
