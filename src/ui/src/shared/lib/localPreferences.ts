import {
  applyPreferences,
  chosenPreferences,
  currentPreferences,
  forgetPreferences,
  validPreferences,
} from '@shared/hooks/usePreferences';

import { applyLanguage, forgetLanguage, storedLanguage } from './i18n';
import { applyTheme, forgetTheme, storedTheme, THEMES } from './themeStore';

import type { PreferenceField, PreferenceValues } from './preferenceSync';

/** What somebody chose on this device, in every store. */
export function chosenHere(): PreferenceValues {
  const language = storedLanguage();
  const theme = storedTheme();
  return {
    ...chosenPreferences(),
    ...(language ? { language } : {}),
    ...(theme ? { theme } : {}),
  };
}

/** What this device would send for a field that was changed here, a default included. */
export function valueHere(field: PreferenceField) {
  if (field === 'language') return storedLanguage() ?? undefined;
  if (field === 'theme') return storedTheme() ?? undefined;
  return currentPreferences()[field];
}

/** Puts values saved with the account into the local stores. Unknown ones are ignored. */
export function applyHere(values: Readonly<Record<string, unknown>>): void {
  const { language, theme } = values;
  if ((language === 'en' || language === 'pl') && language !== storedLanguage()) {
    applyLanguage(language);
  }
  const known = THEMES.find((t) => t === theme);
  if (known && known !== storedTheme()) applyTheme(known);
  const rest = validPreferences(values);
  if (Object.keys(rest).length > 0) applyPreferences(rest);
}

/** Drops the local copy, so that another account starts as on a new device. */
export function forgetHere(): void {
  forgetLanguage();
  forgetTheme();
  forgetPreferences();
}
