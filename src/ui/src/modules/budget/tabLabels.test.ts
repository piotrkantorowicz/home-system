import { getMobileNav } from '@shared/components/layout/navModel';
import i18n, { initI18n } from '@shared/lib/i18n';
import { beforeAll, describe, expect, it } from 'vitest';

import { budgetModule } from './index';

describe('budget phone tabs', () => {
  beforeAll(() => {
    initI18n([budgetModule]);
  });

  it.each([
    ['en', ['Overview', 'Expenses', 'Settle up']],
    ['pl', ['Przegląd', 'Wydatki', 'Rozlicz']],
  ])('labels the tabs with names that fit in %s', (language, expected) => {
    const nav = getMobileNav(i18n.getFixedT(language), budgetModule, 'Owner');

    expect(nav.tabs.map((tab) => tab.label)).toEqual(expected);
  });
});
