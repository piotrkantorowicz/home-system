/** What each screen shows when its data does not load, with the app's own query client. */
import { dietPlannerModule } from '@modules/diet-planner';
import { queryClient } from '@shared/api/queryClient';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { DaySummaryCard } from './components/calendar-day/DaySummaryCard';
import {
  BodyStatsForm,
  DietReminderSettingsForm,
  EnergyModel,
  GoalsForm,
  HydrationConfigForm,
  MealScheduleForm,
  WeightHistorySection,
} from './components/settings';
import Calendar from './pages/Calendar';
import Dashboard from './pages/Dashboard';
import Hydration from './pages/Hydration';
import NutritionSummary from './pages/NutritionSummary';
import ShoppingList from './pages/ShoppingList';
import ProductDetail from './pages/products/ProductDetail';
import ProductList from './pages/products/ProductList';
import RecipeList from './pages/recipes/RecipeList';

import type { ReactElement } from 'react';

import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const API = 'http://localhost:5050/api/v1';
const SERVER = /The server could not load this data/;
const CONNECTION = /Check your connection/;
const page = { items: [], totalCount: 0, page: 1, pageSize: 50, totalPages: 0 };
const goals = {
  id: 'g',
  dailyCalorieTarget: 2000,
  proteinGrams: 100,
  carbsGrams: null,
  fatGrams: null,
  fiberGrams: null,
  planStartDate: '2026-01-01',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: null,
};
const schedule = {
  id: 's',
  slots: [{ id: 'slot', name: 'Breakfast', defaultTime: '07:00', sortOrder: 0 }],
};

const answers: Record<string, unknown> = {
  products: page,
  recipes: page,
  meals: [],
  goals,
  'meal-schedule': schedule,
  profile: { heightCm: 180, currentWeightKg: 80, targetWeightKg: 75 },
  'profile/prediction': {
    bmr: 1700,
    tdee: 2300,
    dailyDeficit: 300,
    weeklyWeightChange: -0.3,
    estimatedGoalDate: null,
    currentBmi: 24.7,
    targetBmi: null,
  },
  'weight-entries': [],
  'hydration/config': { dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: true },
  'hydration/intake': { date: '2026-01-01', totalMl: 0, entries: [] },
  'diet-reminder-settings': null,
  'meals/nutrition-summary': [],
  'meals/shopping-list': [],
};

const respond = (path: string, answer: () => Response | Promise<Response>) => {
  server.use(http.get(`${API}/${path}`, answer));
};
// Without a body, as from a proxy: the hooks must not take it for "nothing set yet".
const fail = (path: string) => {
  respond(path, () => new HttpResponse(null, { status: 500, headers: { 'Content-Length': '0' } }));
};
const recover = (path: string) => {
  respond(path, () => HttpResponse.json(answers[path] as null));
};

function show(screenUnderTest: ReactElement, url = '/') {
  const Wrapper = createWrapper(queryClient);
  render(
    <Wrapper>
      <HouseholdWrapper>
        <ToastProvider>
          <MemoryRouter initialEntries={[url]}>{screenUnderTest}</MemoryRouter>
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
}

const defaults = queryClient.getDefaultOptions();

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
});
beforeEach(() => {
  initI18n([dietPlannerModule]);
  Object.keys(answers).forEach(recover);
});
afterEach(() => {
  queryClient.clear();
});
afterAll(() => {
  queryClient.setDefaultOptions(defaults);
});

interface Case {
  name: string;
  ui: ReactElement;
  url?: string;
  path: string;
  /** Claims that nothing is there, or lets the person overwrite what was not read. */
  hidden: RegExp;
  /** Only on screen once the data has loaded. */
  loaded: RegExp;
}

const cases: Case[] = [
  {
    name: 'products',
    ui: <ProductList />,
    path: 'products',
    hidden: /0 products|No products found/,
    loaded: /No products found/,
  },
  {
    name: 'recipes',
    ui: <RecipeList />,
    path: 'recipes',
    hidden: /No recipes found/,
    loaded: /No recipes found/,
  },
  {
    name: 'week plan',
    ui: <Calendar />,
    url: '/?view=week',
    path: 'meals',
    hidden: /\b0 kcal|Breakfast/,
    loaded: /Breakfast/,
  },
  {
    name: 'week plan without meal times',
    ui: <Calendar />,
    url: '/?view=week',
    path: 'meal-schedule',
    hidden: /\b0 kcal/,
    loaded: /Breakfast/,
  },
  {
    name: 'day plan',
    ui: <Calendar />,
    url: '/?view=day',
    path: 'meals',
    hidden: /Breakfast/,
    loaded: /Breakfast/,
  },
  {
    name: 'week goals',
    ui: <Calendar />,
    url: '/?view=week',
    path: 'goals',
    hidden: /Set up goals/,
    loaded: /\/ 14 000 kcal/,
  },
  {
    name: 'dashboard',
    ui: <Dashboard />,
    path: 'meals',
    hidden: /\b0 kcal/,
    loaded: /Last 7 days/,
  },
  {
    name: 'nutrition summary',
    ui: <NutritionSummary />,
    path: 'meals/nutrition-summary',
    hidden: /No meal data for the selected range/,
    loaded: /No meal data for the selected range/,
  },
  {
    name: 'shopping list',
    ui: <ShoppingList />,
    path: 'meals/shopping-list',
    hidden: /Nothing to buy/i,
    loaded: /Nothing to buy/i,
  },
  {
    name: 'water',
    ui: <Hydration />,
    path: 'hydration/intake',
    hidden: /0 drinks/,
    loaded: /0 drinks/,
  },
  {
    name: 'water of a day',
    ui: <DaySummaryCard date="2026-01-01" meals={[]} goals={null} />,
    path: 'hydration/intake',
    hidden: /of 2\.5 L/,
    loaded: /of 2\.5 L/,
  },
  {
    name: 'energy model',
    ui: <EnergyModel />,
    path: 'goals',
    hidden: /Add details/,
    loaded: /TDEE/,
  },
  {
    name: 'weight history',
    ui: <WeightHistorySection />,
    path: 'weight-entries',
    hidden: /Log a weight entry to see/,
    loaded: /Log a weight entry to see/,
  },
];

describe('a first load that fails', () => {
  it.each(cases)('$name: error with Retry instead of empty data', async (c) => {
    fail(c.path);
    show(c.ui, c.url);

    expect(await screen.findByRole('alert')).toHaveTextContent(SERVER);
    expect(document.body).not.toHaveTextContent(c.hidden);

    recover(c.path);
    await userEvent.click(screen.getByRole('button', { name: /^Retry/ }));

    await waitFor(() => {
      expect(document.body).toHaveTextContent(c.loaded);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('blames the connection only when no answer came', async () => {
    respond('products', () => HttpResponse.error());
    show(<ProductList />);
    expect(await screen.findByRole('alert')).toHaveTextContent(CONNECTION);
  });
});

const forms = [
  { name: 'goals', ui: <GoalsForm />, path: 'goals' },
  { name: 'profile', ui: <BodyStatsForm />, path: 'profile' },
  { name: 'meal times', ui: <MealScheduleForm />, path: 'meal-schedule' },
  { name: 'water', ui: <HydrationConfigForm />, path: 'hydration/config' },
  { name: 'reminders', ui: <DietReminderSettingsForm />, path: 'diet-reminder-settings' },
];

describe('the energy model', () => {
  it('does not ask for details while the figures load or load again', async () => {
    server.use(
      http.get(`${API}/profile/prediction`, async () => {
        await delay(50);
        return new HttpResponse(null, { status: 500, headers: { 'Content-Length': '0' } });
      }),
    );
    show(<EnergyModel />);
    const asked = vi.fn();
    const watch = new MutationObserver(() => {
      if (document.body.textContent.includes('Add details')) asked();
    });
    watch.observe(document.body, { childList: true, subtree: true });

    expect(document.body).not.toHaveTextContent('Add details');
    await screen.findByRole('alert');
    recover('profile/prediction');
    await userEvent.click(screen.getByRole('button', { name: 'Retry: Energy model' }));
    expect(await screen.findByText('TDEE')).toBeInTheDocument();
    watch.disconnect();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('another range', () => {
  it('nutrition: does not show the previous figures while it loads', async () => {
    show(<NutritionSummary />);
    await screen.findByText(/No meal data for the selected range/);

    respond('meals/nutrition-summary', async () => {
      await delay('infinite');
      return HttpResponse.json([]);
    });
    await userEvent.click(screen.getByRole('radio', { name: /30/ }));
    expect(screen.queryByText(/No meal data for the selected range/)).not.toBeInTheDocument();
  });
});

describe('a page that waits for its data with Suspense', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('opened offline, loads by itself once back online', async () => {
    respond('products/p1', () => HttpResponse.json(null, { status: 404 }));
    queryClient.mount();
    onlineManager.setOnline(false);
    show(
      <Suspense fallback="waiting">
        <Routes>
          <Route path="/products/:id" element={<ProductDetail />} />
        </Routes>
      </Suspense>,
      '/products/p1',
    );
    expect(await screen.findByText('waiting')).toBeInTheDocument();
    expect(queryClient.getQueryState(['products', 'p1'])?.fetchStatus).toBe('paused');

    act(() => {
      onlineManager.setOnline(true);
    });
    await waitFor(() => {
      expect(screen.queryByText('waiting')).not.toBeInTheDocument();
    });
    queryClient.unmount();
  });
});

describe('settings forms', () => {
  it.each(forms)('$name: cannot be edited or saved until loaded', async ({ ui, path }) => {
    fail(path);
    show(ui);

    expect(await screen.findByRole('alert')).toHaveTextContent(SERVER);
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
    expect(document.querySelector('input, select')).toBeNull();

    recover(path);
    await userEvent.click(screen.getByRole('button', { name: /^Retry/ }));
    expect(await screen.findByRole('button', { name: /save/i })).toBeInTheDocument();
  });

  it.each([
    ['goals', <GoalsForm key="g" />, () => HttpResponse.json(null)],
    ['profile', <BodyStatsForm key="p" />, () => new HttpResponse(null, { status: 404 })],
    ['meal-schedule', <MealScheduleForm key="m" />, () => HttpResponse.json(null)],
    [
      'diet-reminder-settings',
      <DietReminderSettingsForm key="r" />,
      () => HttpResponse.json({ title: 'Not Found' }, { status: 404 }),
    ],
  ])('%s: nothing set yet is an empty form, not an error', async (path, ui, answer) => {
    respond(path, answer);
    show(ui);
    expect(await screen.findByRole('button', { name: /save/i })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('a background refetch that fails', () => {
  it('keeps the goals form and what was typed', async () => {
    show(<GoalsForm />);
    const input = await screen.findByDisplayValue('2000');
    await userEvent.clear(input);
    await userEvent.type(input, '1500');

    fail('goals');
    await act(() => queryClient.refetchQueries());

    expect(queryClient.getQueryCache().getAll()[0]?.state.errorUpdateCount).toBe(1);
    expect(screen.getByDisplayValue('1500')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the week plan', async () => {
    show(<Calendar />, '/?view=week');
    expect(await screen.findByText('Breakfast')).toBeInTheDocument();

    fail('meals');
    await act(() => queryClient.refetchQueries());

    expect(screen.getByText('Breakfast')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
