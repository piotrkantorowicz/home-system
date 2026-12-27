import { afterEach, describe, expect, it } from 'vitest';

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
