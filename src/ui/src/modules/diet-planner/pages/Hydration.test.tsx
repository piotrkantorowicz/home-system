import { ToastProvider } from '@shared/context/ToastContext';
import { __resetPreferences, usePreferences } from '@shared/hooks/usePreferences';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWrapper } from '../../../test/utils/queryWrapper';
import { lastDates } from '../utils/waterHistory';
import { iso } from '../utils/weekHistory';

import Hydration from './Hydration';

import { server } from '@/test/mocks/server';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key} ${JSON.stringify(opts)}` : key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

const BASE = 'http://localhost:5050';
const config = (over: Record<string, unknown> = {}) =>
  http.get(`${BASE}/api/v1/hydration/config`, () =>
    HttpResponse.json({
      id: 'c',
      userId: 'u',
      dailyWaterTargetMl: 2500,
      glassSizeMl: 250,
      trackWaterIntake: true,
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: null,
      ...over,
    }),
  );

function renderPage(url = '/') {
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <ToastProvider>
        <MemoryRouter initialEntries={[url]}>
          <Hydration />
        </MemoryRouter>
      </ToastProvider>
    </Wrapper>,
  );
}

describe('Hydration page', () => {
  afterEach(__resetPreferences);

  it('shows what is left and the days in ounces when those are preferred', async () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('volumeUnit', 'oz');
    });
    server.use(
      config(),
      http.get(`${BASE}/api/v1/hydration/intake`, () =>
        HttpResponse.json({ date: 'x', totalMl: 750, entries: [] }),
      ),
    );
    renderPage();

    expect(await screen.findByText(/hydration.to_go/)).toHaveTextContent('"amount":"59 oz"');
    expect((await screen.findAllByText('25')).length).toBeGreaterThan(0);
    expect(screen.queryByText('0.8')).not.toBeInTheDocument();
  });

  it('names litres on the goal line, as the days are in litres', async () => {
    server.use(
      config(),
      http.get(`${BASE}/api/v1/hydration/intake`, () =>
        HttpResponse.json({ date: 'x', totalMl: 750, entries: [] }),
      ),
    );
    renderPage();

    expect(await screen.findByText(/hydration.goal_line/)).toHaveTextContent('"amount":"2.5 L"');
    expect((await screen.findAllByText('0.8')).length).toBeGreaterThan(0);
  });

  it('gives the days their unit when there is no goal line', async () => {
    server.use(
      config({ dailyWaterTargetMl: 0 }),
      http.get(`${BASE}/api/v1/hydration/intake`, () =>
        HttpResponse.json({ date: 'x', totalMl: 750, entries: [] }),
      ),
    );
    renderPage();

    expect((await screen.findAllByText('0.8 L')).length).toBeGreaterThan(0);
    expect(screen.queryByText('0.8')).not.toBeInTheDocument();
  });

  it('offers 250/330/500 ml quick adds and lists entries newest first', async () => {
    server.use(
      config(),
      http.get(`${BASE}/api/v1/hydration/intake`, () =>
        HttpResponse.json({
          date: 'x',
          totalMl: 750,
          entries: [
            { id: '1', amountMl: 250, timestamp: '2024-01-15T08:00:00', note: 'first' },
            { id: '2', amountMl: 500, timestamp: '2024-01-15T20:00:00', note: 'last' },
          ],
        }),
      ),
    );
    renderPage();

    await screen.findByText('hydration.quick_glass');
    expect(screen.getByRole('button', { name: /\+330/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\+500/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'hydration.custom_trigger' })).toBeInTheDocument();

    const notes = screen.getAllByText(/^(first|last)$/).map((n) => n.textContent);
    expect(notes).toEqual(['last', 'first']);
    expect(screen.getByText(/hydration.drinks_count.*"count":2/)).toBeInTheDocument();
  });

  it('keeps focus on a quick add button while the drink is being saved', async () => {
    server.use(
      config(),
      // Never answers: the save stays pending.
      http.post(`${BASE}/api/v1/hydration/intake`, () => new Promise<never>(() => undefined)),
    );
    const user = userEvent.setup();
    renderPage();
    const quickAdd = await screen.findByRole('button', { name: /\+330/ });
    quickAdd.focus();

    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(quickAdd).toHaveAttribute('aria-disabled', 'true');
    });
    // A `disabled` button loses focus in a browser, which jsdom does not show.
    expect(quickAdd).not.toBeDisabled();
    expect(quickAdd).toHaveFocus();
  });

  it('keeps keyboard focus through deleting a water entry', async () => {
    let entries = [{ id: '1', amountMl: 250, timestamp: '2024-01-15T08:00:00', note: 'first' }];
    server.use(
      config(),
      http.get(`${BASE}/api/v1/hydration/intake`, () =>
        HttpResponse.json({ date: 'x', totalMl: 250, entries }),
      ),
      http.delete(`${BASE}/api/v1/hydration/intake/:id`, () => {
        entries = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderPage();
    const trash = () => screen.getByRole('button', { name: 'hydration.delete_entry_aria' });
    (await screen.findByRole('button', { name: 'hydration.delete_entry_aria' })).focus();

    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'hydration.remove_entry_no' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(trash()).toHaveFocus();

    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'hydration.remove_entry_yes' }).focus();
    await user.keyboard('{Enter}');

    const heading = screen.getByRole('heading', { name: 'hydration.entries_header' });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
  });

  /** Two entries, the first one's DELETE held until `release`, pressed with Yes on its row. */
  async function startDeletingTheNewest() {
    let entries = [
      { id: '1', amountMl: 250, timestamp: '2024-01-15T08:00:00', note: 'first' },
      { id: '2', amountMl: 500, timestamp: '2024-01-15T20:00:00', note: 'last' },
    ];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      config(),
      http.get(`${BASE}/api/v1/hydration/intake`, () =>
        HttpResponse.json({ date: 'x', totalMl: 750, entries }),
      ),
      http.delete(`${BASE}/api/v1/hydration/intake/:id`, async () => {
        await held;
        entries = entries.filter((e) => e.id !== '2');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('last');
    const [newest] = screen.getAllByRole('button', { name: 'hydration.delete_entry_aria' });
    if (!newest) throw new Error('no entry to delete');
    await user.click(newest);
    await user.click(screen.getByRole('button', { name: 'hydration.remove_entry_yes' }));
    const removed = () =>
      waitFor(() => {
        expect(screen.queryByText(/hydration.drinks_count.*"count":2/)).not.toBeInTheDocument();
      });
    return { user, release, removed };
  }

  it('leaves focus where it went while a water entry was being deleted', async () => {
    const { release, removed } = await startDeletingTheNewest();
    const quickAdd = screen.getByRole('button', { name: /\+330/ });
    quickAdd.focus();

    release();
    await removed();

    expect(quickAdd).toHaveFocus();
  });

  it("keeps another row's confirmation open when a delete finishes", async () => {
    const { user, release, removed } = await startDeletingTheNewest();
    const trash = screen.getByRole('button', { name: 'hydration.delete_entry_aria' });
    await user.click(trash);
    const no = screen.getByRole('button', { name: 'hydration.remove_entry_no' });

    release();
    await removed();

    expect(no).toBeInTheDocument();
    expect(no).toHaveFocus();
  });

  it('states the goal-met denominator over completed days', async () => {
    server.use(
      config(),
      http.get(`${BASE}/api/v1/hydration/intake`, () =>
        HttpResponse.json({ date: 'x', totalMl: 3000, entries: [] }),
      ),
    );
    renderPage();

    // every day reports 3000 ml against a 2500 ml goal: 6 completed days, all met
    expect(await screen.findByText(/hydration.goal_met.*"met":6,"total":6/)).toBeInTheDocument();
  });

  it('represents disabled tracking without logging controls', async () => {
    server.use(config({ trackWaterIntake: false }));
    renderPage();

    expect(await screen.findByText(/hydration.tracking_off/)).toBeInTheDocument();
    expect(screen.queryByText('hydration.quick_glass')).not.toBeInTheDocument();
  });

  it.each([
    ['a goal of zero', config({ dailyWaterTargetMl: 0 })],
    [
      'no saved settings',
      http.get(`${BASE}/api/v1/hydration/config`, () => HttpResponse.json(null)),
    ],
  ])('links to water settings and shows no progress bar with %s', async (_, handler) => {
    server.use(handler);
    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/hydration.no_goal/)).toBeInTheDocument();
    });
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'hydration.water_settings' })[0]).toHaveAttribute(
      'href',
      '/diet-planner/profile?section=hydration',
    );
  });

  it('adds the configured glass size in one tap', async () => {
    let sent: unknown;
    server.use(
      config({ glassSizeMl: 400 }),
      http.post(`${BASE}/api/v1/hydration/intake`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json('new', { status: 201 });
      }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: /\+400 ml.*quick_glass/ }));

    await waitFor(() => {
      expect(sent).toEqual({ date: iso(new Date()), amountMl: 400 });
    });
    expect(screen.queryByRole('button', { name: /\+250/ })).not.toBeInTheDocument();
  });

  describe('for another day', () => {
    const today = iso(new Date());
    const [yesterday = ''] = lastDates(today, 2);

    /** A server that keeps one drink per day, named after the day. */
    function serveDays() {
      const sent: { date: string; amountMl: number }[] = [];
      server.use(
        config(),
        http.get(`${BASE}/api/v1/hydration/intake`, ({ request }) => {
          const date = new URL(request.url).searchParams.get('date') ?? '';
          return HttpResponse.json({
            date,
            totalMl: 500,
            entries: [
              { id: date, amountMl: 500, timestamp: new Date().toISOString(), note: `on ${date}` },
            ],
          });
        }),
        http.post(`${BASE}/api/v1/hydration/intake`, async ({ request }) => {
          sent.push((await request.json()) as { date: string; amountMl: number });
          return HttpResponse.json('new', { status: 201 });
        }),
      );
      return sent;
    }

    it('shows and adds water of the chosen day', async () => {
      const sent = serveDays();
      renderPage();
      expect(await screen.findByText(`on ${today}`)).toBeInTheDocument();

      await userEvent.selectOptions(
        screen.getByRole('combobox', { name: 'hydration.choose_day' }),
        'hydration.yesterday',
      );
      const row = screen.getByText(`on ${yesterday}`).closest('li');
      expect(screen.queryByText(`on ${today}`)).not.toBeInTheDocument();
      expect(screen.getByText(/hydration.below_goal/)).toHaveTextContent('"amount":"2.0 L"');
      // It was logged today: that time is not when the drink of yesterday was.
      if (!row) throw new Error('no row');
      expect(within(row).queryByText(/\d:\d\d/)).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /\+330/ }));

      await waitFor(() => {
        expect(sent).toEqual([{ date: yesterday, amountMl: 330 }]);
      });
    });

    it('opens on the day in the address', async () => {
      serveDays();
      renderPage(`/?date=${yesterday}`);
      expect(await screen.findByText(`on ${yesterday}`)).toBeInTheDocument();
    });

    it('opens on today for a day it does not offer', async () => {
      serveDays();
      renderPage('/?date=2020-01-01');
      expect(await screen.findByText(`on ${today}`)).toBeInTheDocument();
    });
  });
});
