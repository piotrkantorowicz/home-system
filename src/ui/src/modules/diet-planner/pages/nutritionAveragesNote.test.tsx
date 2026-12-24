import { render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../locales/en.json';
import pl from '../locales/pl.json';

import NutritionSummary from './NutritionSummary';

const useNutritionSummary = vi.fn<() => unknown>();
const useGoals = vi.fn<() => { data: { dailyCalorieTarget: number } | null }>();

vi.mock('@modules/diet-planner/api/hooks/useGoals', () => ({
  useGoals: () => useGoals(),
}));
vi.mock('@modules/diet-planner/api/hooks/useMeals', () => ({
  useNutritionSummary: () => useNutritionSummary(),
}));

/** `fullDays` logged days before today (2026-10-20), plus today. */
function logged(fullDays: number, todayCalories = 2000) {
  const data = Array.from({ length: fullDays + 1 }, (_, i) => ({
    date: `2026-10-${String(20 - i).padStart(2, '0')}`,
    calories: i === 0 ? todayCalories : 2000,
    protein: 100,
    carbs: 200,
    fat: 70,
    fiber: 20,
  }));
  return { data, isLoading: false, isError: false };
}

async function renderIn(lang: string) {
  const i18n = createInstance({
    lng: lang,
    resources: { en: { translation: en }, pl: { translation: pl } },
    interpolation: { escapeValue: false },
  });
  await i18n.init();
  render(
    <I18nextProvider i18n={i18n}>
      <NutritionSummary />
    </I18nextProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 20, 12));
  useGoals.mockReturnValue({ data: null });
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
    useNutritionSummary.mockReturnValue(logged(fullDays));
    await renderIn(lang);

    expect(screen.getByText(note)).toBeInTheDocument();
  });
});

describe('NutritionSummary over-target tile', () => {
  beforeEach(() => {
    useGoals.mockReturnValue({ data: { dailyCalorieTarget: 2000 } });
  });

  it.each([
    ['en', 'None over target, without today'],
    ['pl', 'Żaden dzień ponad cel, bez dzisiejszego'],
  ])('says in %s that today is left out when only today is over', async (lang, hint) => {
    useNutritionSummary.mockReturnValue(logged(2, 2500));
    await renderIn(lang);

    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  // 2 060.4 kcal is past the 3% band, but its bar and row show 2 060, which is not.
  it.each([
    ['en', 2000, 'None over target'],
    ['en', 2060.4, 'None over target'],
    ['pl', 2000, 'Żaden dzień ponad cel'],
  ])('keeps the plain text in %s when today is at %f kcal', async (lang, calories, hint) => {
    useNutritionSummary.mockReturnValue(logged(2, calories));
    await renderIn(lang);

    expect(screen.getByText(hint)).toBeInTheDocument();
  });
});
