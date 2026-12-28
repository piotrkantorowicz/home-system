import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import sharedEn from '../locales/en.json';
import sharedPl from '../locales/pl.json';

import { markPreferenceChanged } from './preferenceSync';

import type { AppModule } from './module-registry';

const STORAGE_KEY = 'home-system-lang';

/**
 * Deep-merge source into target. For overlapping keys whose values are both
 * plain objects, the merge recurses instead of overwriting.
 */
function deepMerge(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
): Record<string, unknown> {
  for (const key of Object.keys(source)) {
    const tVal = target[key];
    const sVal = source[key];

    if (
      tVal &&
      sVal &&
      typeof tVal === 'object' &&
      typeof sVal === 'object' &&
      !Array.isArray(tVal) &&
      !Array.isArray(sVal)
    ) {
      target[key] = deepMerge(
        { ...(tVal as Record<string, unknown>) },
        sVal as Record<string, unknown>,
      );
    } else {
      target[key] = sVal;
    }
  }
  return target;
}

/** The first language the browser asks for that the app speaks; English when it asks for neither. */
function browserLanguage(): 'en' | 'pl' {
  for (const tag of navigator.languages) {
    const primary = tag.toLowerCase().split('-')[0];
    if (primary === 'en' || primary === 'pl') return primary;
  }
  return 'en';
}

// The language that is being applied rather than picked, while it is applied.
let applying: string | null = null;

// Only a change is stored, so a language taken from the browser stays unchosen.
function rememberLanguage(lng: string) {
  localStorage.setItem(STORAGE_KEY, lng);
  document.documentElement.lang = lng;
  if (lng !== applying) markPreferenceChanged('language');
}

/** The language kept on this device, or `null` when nobody has chosen one. */
export function storedLanguage(): 'en' | 'pl' | null {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === 'en' || stored === 'pl' ? stored : null;
}

/** Switches to a language that was saved elsewhere. */
export function applyLanguage(lng: 'en' | 'pl') {
  applying = lng;
  // The resources are bundled, so the listener above runs before this returns.
  void i18n.changeLanguage(lng);
  applying = null;
}

/** Goes back to the browser's language, as on a device where nobody has chosen. */
export function forgetLanguage() {
  applyLanguage(browserLanguage());
  localStorage.removeItem(STORAGE_KEY);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    const stored = storedLanguage();
    if (stored && stored !== i18n.language) applyLanguage(stored);
  });
}

export function initI18n(modules: readonly AppModule[]) {
  const defaultLang = storedLanguage() ?? browserLanguage();

  // Build fresh translation objects (spread to avoid mutating imported modules)
  const enTranslation: Record<string, unknown> = { ...sharedEn };
  const plTranslation: Record<string, unknown> = { ...sharedPl };

  const enResources: Record<string, Record<string, unknown>> = {};
  const plResources: Record<string, Record<string, unknown>> = {};

  // For each module: register every declared namespace as its own resource bundle,
  // and also deep-merge into the default `translation` namespace so callers using
  // `useTranslation()` (no namespace) keep resolving keys from any module.
  for (const mod of modules) {
    for (const [ns, content] of Object.entries(mod.i18nResources.en)) {
      enResources[ns] = content as Record<string, unknown>;
      deepMerge(enTranslation, content as Record<string, unknown>);
    }
    for (const [ns, content] of Object.entries(mod.i18nResources.pl)) {
      plResources[ns] = content as Record<string, unknown>;
      deepMerge(plTranslation, content as Record<string, unknown>);
    }
  }

  // `init` announces the language too, and a listener from an earlier call would store it.
  i18n.off('languageChanged', rememberLanguage);

  void i18n.use(initReactI18next).init({
    lng: defaultLang,
    initAsync: false,
    resources: {
      en: { translation: enTranslation, ...enResources },
      pl: { translation: plTranslation, ...plResources },
    },
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });

  // Screen readers pick their voice by it.
  document.documentElement.lang = defaultLang;

  i18n.on('languageChanged', rememberLanguage);
}

export default i18n;
