import { getMobileNav } from '@shared/components/layout/navModel';
import i18n, { initI18n } from '@shared/lib/i18n';
import { beforeAll, describe, expect, it } from 'vitest';

import { dietPlannerModule } from './index';

describe('diet planner phone tabs', () => {
  beforeAll(() => {
    initI18n([dietPlannerModule]);
  });

  it.each([
    ['en', ['Today', 'Plan', 'Recipes', 'Shopping']],
    ['pl', ['Dziś', 'Plan', 'Przepisy', 'Zakupy']],
  ])('labels the tabs with short names in %s', (language, expected) => {
    const nav = getMobileNav(i18n.getFixedT(language), dietPlannerModule);

    expect(nav.tabs.map((tab) => tab.label)).toEqual(expected);
  });
});
