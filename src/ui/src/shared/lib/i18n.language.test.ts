import { afterEach, describe, expect, it, vi } from 'vitest';

import i18n, { initI18n } from './i18n';

describe('the language of the page', () => {
  afterEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
  });

  it('is the stored one at the start and follows a change', async () => {
    localStorage.setItem('home-system-lang', 'pl');
    initI18n([]);
    expect(document.documentElement).toHaveAttribute('lang', 'pl');

    await i18n.changeLanguage('en');
    expect(document.documentElement).toHaveAttribute('lang', 'en');
  });
});

describe('the first language', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.lang = 'en';
  });

  function browserSpeaks(...languages: string[]) {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
  }

  it.each([
    [['pl-PL', 'en-US'], 'pl'],
    [['PL'], 'pl'],
    [['en-GB', 'pl'], 'en'],
    [['de-DE', 'pl-PL', 'en'], 'pl'],
    [['de-DE', 'fr'], 'en'],
    [['plt'], 'en'],
    [[], 'en'],
  ])('comes from the browser: %j gives %s', (languages, expected) => {
    browserSpeaks(...languages);
    initI18n([]);
    expect(i18n.language).toBe(expected);
    expect(document.documentElement).toHaveAttribute('lang', expected);
  });

  it('is the stored one, whatever the browser speaks', () => {
    browserSpeaks('pl-PL');
    localStorage.setItem('home-system-lang', 'en');
    initI18n([]);
    expect(i18n.language).toBe('en');
  });

  it('is not stored until somebody picks one', () => {
    browserSpeaks('pl-PL');
    initI18n([]);
    expect(localStorage.getItem('home-system-lang')).toBeNull();
  });
});

describe('a language changed in another tab', () => {
  afterEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
  });

  it('is applied to this one', () => {
    initI18n([]);
    localStorage.setItem('home-system-lang', 'pl');

    window.dispatchEvent(new StorageEvent('storage', { key: 'home-system-lang' }));

    expect(i18n.language).toBe('pl');
  });
});
