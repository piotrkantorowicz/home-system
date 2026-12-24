import { render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../locales/en.json';
import pl from '../locales/pl.json';

import NutritionSummary from './NutritionSummary';

const useNutritionSummary = vi.fn<() => unknown>();

vi.mock('@modules/diet-planner/api/hooks/useGoals', () => ({
  useGoals: () => ({ data: null }),
}));
vi.mock('@modules/diet-planner/api/hooks/useMeals', () => ({
  useNutritionSummary: () => useNutritionSummary(),
}));

/** `fullDays` logged days before today (2026-10-20), plus today. */
function logged(fullDays: number) {
  const data = Array.from({ length: fullDays + 1 }, (_, i) => ({
    date: `2026-10-${String(20 - i).padStart(2, '0')}`,
    calories: 2000,
    protein: 100,
    carbs: 200,
    fat: 70,
    fiber: 20,
  }));
  return { data, isLoading: false, isError: false };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 20, 12));
});
afterEach(() => {
  vi.useRealTimers();
});
describe('NutritionSummary averages note', () => {
  it.each([
    ['en', 0, 'No full day logged yet'],
    ['en', 1, 'Averages use 1 logged day, without today'],
    ['en', 2, 'Averages use 2 logged days, without today'],
    ['pl', 0, 'Nie ma jeszcze pełnego dnia z wpisami'],
    ['pl', 1, 'Średnie z 1 zapisanego dnia, bez dzisiejszego'],
    ['pl', 2, 'Średnie z 2 zapisanych dni, bez dzisiejszego'],
    ['pl', 5, 'Średnie z 5 zapisanych dni, bez dzisiejszego'],
  ])('says in %s which days count (%i full days)', async (lang, fullDays, note) => {
    const i18n = createInstance({
      lng: lang,
      resources: { en: { translation: en }, pl: { translation: pl } },
      interpolation: { escapeValue: false },
    });
    await i18n.init();
    useNutritionSummary.mockReturnValue(logged(fullDays));
    render(
      <I18nextProvider i18n={i18n}>
        <NutritionSummary />
      </I18nextProvider>,
    );

    expect(screen.getByText(note)).toBeInTheDocument();
  });
});
