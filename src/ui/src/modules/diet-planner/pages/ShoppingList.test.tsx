import { ToastProvider } from '@shared/context/ToastContext';
import { usePreferences } from '@shared/hooks/usePreferences';
import { QueryClient } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';
import { ShoppingCheckSync } from '../components/ShoppingCheckSync';

import ShoppingList from './ShoppingList';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';
const LIST = `${BASE}/api/v1/meals/shopping-list`;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) =>
      o && 'done' in o
        ? `${String(o.done)}/${String(o.total)}`
        : o && 'more' in o
          ? `${key}: ${String(o.more)} / ${String(o.bought)}`
          : key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

interface Row {
  productId: string;
  productName: string;
  totalAmount: number;
  unit: string;
  isChecked: boolean;
  hidden?: boolean;
}

const flour: Row = {
  productId: 'p-1',
  productName: 'Flour',
  totalAmount: 1200,
  unit: 'g',
  isChecked: false,
};
const milk: Row = {
  productId: 'p-2',
  productName: 'Milk',
  totalAmount: 1000,
  unit: 'ml',
  isChecked: false,
};
const seed: Row[] = [
  flour,
  milk,
  { productId: 'p-3', productName: 'Eggs', totalAmount: 8, unit: 'piece', isChecked: true },
];

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

function renderPage(page = <ShoppingList />, client?: QueryClient, myRole = 'Owner') {
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      <HouseholdWrapper myRole={myRole}>
        <ToastProvider>
          <MemoryRouter>
            <ShoppingCheckSync />
            {page}
          </MemoryRouter>
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
}

/** The page's default range on the Wednesday that the tests run on, as `from:to`. */
const range = () => '2026-10-05:2026-10-11';

function setWeekStart(day: 'monday' | 'sunday') {
  const { result, unmount } = renderHook(() => usePreferences());
  act(() => {
    result.current.set('weekStart', day);
  });
  unmount();
}

/** Collects the files the page offers for download. */
function captureDownloads() {
  const files: Blob[] = [];
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: (blob: Blob) => {
        files.push(blob);
        return 'blob:csv';
      },
      revokeObjectURL: vi.fn(),
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  return files;
}

/** Collects the date ranges the page asks the server for. */
function askedRanges() {
  const asked: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname.endsWith('/shopping-list'))
      asked.push(`${String(searchParams.get('From'))}:${String(searchParams.get('To'))}`);
  });
  return asked;
}

describe('ShoppingList', () => {
  // A tiny stateful backend: GET reflects what PUT/DELETE did, like the real household store.
  let items = seed;
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 9, 7, 12), toFake: ['Date'] });
    window.localStorage.clear();
    items = seed.map((i) => ({ ...i }));
    server.use(
      http.get(LIST, () => HttpResponse.json(items)),
      http.put(`${LIST}/checks`, async ({ request }) => {
        const b = (await request.json()) as { productId: string; isChecked: boolean };
        items = items.map((i) =>
          i.productId === b.productId ? { ...i, isChecked: b.isChecked } : i,
        );
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete(`${LIST}/checks`, () => {
        items = items.map((i) => ({ ...i, isChecked: false }));
        return new HttpResponse(null, { status: 204 });
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    setWeekStart('monday');
    server.events.removeAllListeners();
  });

  it.each([
    [11, 'monday', '2026-10-12', '2026-10-18'],
    [7, 'sunday', '2026-10-04', '2026-10-10'],
  ] as const)('opens on day %i with a week from %s on %s', async (day, weekStart, from, to) => {
    vi.setSystemTime(new Date(2026, 9, day, 12));
    setWeekStart(weekStart);
    const asked = askedRanges();
    renderPage();
    await screen.findByText('Flour');
    expect(asked).toEqual([`${from}:${to}`]);
  });

  it.each([
    ['nextWeek', '2026-10-12:2026-10-18'],
    ['next7Days', '2026-10-07:2026-10-13'],
  ])('switches to %s in one step', async (choice, expected) => {
    const asked = askedRanges();
    renderPage();
    await screen.findByText('Flour');
    await userEvent.click(screen.getByTestId('shopping-list-range'));
    expect(screen.getByRole('button', { name: 'shopping_list.range.thisWeek' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('shopping-list-from')).toHaveAccessibleName(
      /^shopping_list\.from \d/,
    );
    expect(screen.getByTestId('shopping-list-to')).toHaveAccessibleName(/^shopping_list\.to \d/);
    await userEvent.click(screen.getByRole('button', { name: `shopping_list.range.${choice}` }));

    await waitFor(() => {
      expect(asked.at(-1)).toBe(expected);
    });
    expect(screen.queryByRole('group', { name: 'shopping_list.quick_ranges' })).toBeNull();
  });

  it('copies what is still to buy, with the amounts on screen', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    renderPage();
    await screen.findByText('Flour');
    await user.click(screen.getByTestId('shopping-list-copy'));
    expect(write).toHaveBeenCalledWith('Flour — 1.2 kg\nMilk — 1 L');
  });

  it('exports the same rows and amounts as CSV', async () => {
    const files = captureDownloads();
    renderPage();
    await screen.findByText('Flour');
    await userEvent.click(screen.getByTestId('shopping-list-more'));
    await userEvent.click(await screen.findByTestId('shopping-list-export-csv'));

    expect(await files[0]?.text()).toBe(
      'shopping_list.product,shopping_list.amount,shopping_list.unit\nFlour,1.2,kg\nMilk,1,L',
    );
    vi.unstubAllGlobals();
  });

  describe('with a product whose name is hidden', () => {
    beforeEach(() => {
      items = [
        { ...flour, productName: 'Private product', hidden: true },
        { ...milk, hidden: false },
      ];
    });

    it('names it in the language of the app', async () => {
      renderPage();
      expect(await screen.findByText('calendar.private_product')).toBeInTheDocument();
      expect(screen.getByText('Milk')).toBeInTheDocument();
      expect(screen.queryByText('Private product')).toBeNull();
    });

    it('copies the translated name', async () => {
      const user = userEvent.setup();
      const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      renderPage();
      await screen.findByText('Milk');
      await user.click(screen.getByTestId('shopping-list-copy'));
      expect(write).toHaveBeenCalledWith('calendar.private_product — 1.2 kg\nMilk — 1 L');
    });

    it('exports the translated name as CSV', async () => {
      const files = captureDownloads();
      renderPage();
      await screen.findByText('Milk');
      await userEvent.click(screen.getByTestId('shopping-list-more'));
      await userEvent.click(await screen.findByTestId('shopping-list-export-csv'));
      expect(await files[0]?.text()).toBe(
        'shopping_list.product,shopping_list.amount,shopping_list.unit\ncalendar.private_product,1.2,kg\nMilk,1,L',
      );
      vi.unstubAllGlobals();
    });
  });

  it('has nothing to copy once everything is bought', async () => {
    items = seed.map((i) => ({ ...i, isChecked: true }));
    renderPage();
    await screen.findByText('Flour');
    expect(screen.getByTestId('shopping-list-copy')).toBeDisabled();
  });

  it('shows mixed units, a bought section and progress', async () => {
    renderPage();
    expect(await screen.findByText('Flour')).toBeInTheDocument();
    expect(screen.getByText('1.2 kg')).toBeInTheDocument();
    expect(screen.getByText('1 L')).toBeInTheDocument();
    expect(screen.getByText('8 pcs')).toBeInTheDocument();
    expect(screen.getByTestId('shopping-list-progress')).toHaveTextContent('1/3');
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
  });

  it('sends the check to the household API and keeps it', async () => {
    let body: unknown;
    server.use(
      http.put(`${LIST}/checks`, async ({ request }) => {
        body = await request.json();
        items = items.map((i) => (i.productId === 'p-1' ? { ...i, isChecked: true } : i));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    const row = (await screen.findByText('Flour')).closest('label') as HTMLElement;
    await userEvent.click(within(row).getByRole('checkbox'));
    await waitFor(() => {
      expect(screen.getByTestId('shopping-list-progress')).toHaveTextContent('2/3');
    });
    expect(body).toMatchObject({ productId: 'p-1', unit: 'g', isChecked: true, amount: 1200 });
  });

  it('keeps the check on this device, labelled, when the API refuses', async () => {
    server.use(http.put(`${LIST}/checks`, () => new HttpResponse(null, { status: 500 })));
    renderPage();
    const row = (await screen.findByText('Flour')).closest('label') as HTMLElement;
    await userEvent.click(within(row).getByRole('checkbox'));
    expect(await screen.findByText('shopping_list.saved_locally')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('shopping-list-progress')).toHaveTextContent('2/3');
    });
    const stored = window.localStorage.getItem('home-system-shopping-local:home-1:' + range());
    expect(JSON.parse(stored ?? '{}')).toEqual({ 'p-1|g': { amount: 1200, eatenAmount: 0 } });
  });

  it('clears the local entry once the API accepts the check', async () => {
    const key = 'home-system-shopping-local:home-1:' + range();
    window.localStorage.setItem(key, JSON.stringify({ 'p-1|g': true }));
    renderPage();
    // The kept check is shown, then re-synced to the API and dropped locally.
    await waitFor(() => {
      expect(window.localStorage.getItem(key)).toBeNull();
    });
    expect(items.find((i) => i.productId === 'p-1')?.isChecked).toBe(true);
    await waitFor(() => {
      expect(screen.queryByText('shopping_list.saved_locally')).not.toBeInTheDocument();
    });
  });

  describe('offline', () => {
    const put = vi.fn();
    beforeEach(() => {
      put.mockClear();
      server.use(
        http.put(`${LIST}/checks`, async ({ request }) => {
          if (!navigator.onLine) return HttpResponse.error();
          const body = (await request.json()) as { productId: string };
          put(body);
          items = items.map((i) =>
            i.productId === body.productId ? { ...i, isChecked: true } : i,
          );
          return new HttpResponse(null, { status: 204 });
        }),
      );
    });
    afterEach(() => {
      setOnline(true);
      vi.restoreAllMocks();
    });

    async function tickFlourOffline() {
      const view = renderPage();
      const row = (await screen.findByText('Flour')).closest('label') as HTMLElement;
      setOnline(false);
      await userEvent.click(within(row).getByRole('checkbox'));
      expect(await screen.findByText('shopping_list.waiting_to_sync')).toBeInTheDocument();
      return view;
    }

    it('marks a tick as waiting, without an error for each one, and sends it on reconnect', async () => {
      await tickFlourOffline();
      expect(screen.queryByText('shopping_list.saved_locally_toast')).not.toBeInTheDocument();
      expect(screen.getByTestId('shopping-list-progress')).toHaveTextContent('2/3');

      setOnline(true);

      await waitFor(() => {
        expect(put).toHaveBeenCalledWith(
          expect.objectContaining({ productId: 'p-1', amount: 1200 }),
        );
      });
      await waitFor(() => {
        expect(screen.queryByText(/waiting_to_sync|saved_locally/)).not.toBeInTheDocument();
      });
      expect(screen.getByTestId('shopping-list-progress')).toHaveTextContent('2/3');
    });

    it('sends what was eaten when it was ticked, not what is eaten by now', async () => {
      const flour = { productId: 'p-1', productName: 'Flour', unit: 'g', isChecked: false };
      items = [{ ...flour, totalAmount: 100, eatenAmount: 30 } as (typeof seed)[number]];
      await tickFlourOffline();
      items = [{ ...flour, totalAmount: 50, eatenAmount: 130 } as (typeof seed)[number]];

      setOnline(true);

      await waitFor(() => {
        expect(put).toHaveBeenCalledWith(
          expect.objectContaining({ productId: 'p-1', amount: 100, eatenAmount: 30 }),
        );
      });
    });

    it('keeps the tick at once, not after the retries of the list', async () => {
      // As in the app: a failed query is tried again after a second, then two, then four.
      const client = new QueryClient({
        defaultOptions: { queries: { networkMode: 'always', retry: 3 } },
      });
      renderPage(<ShoppingList />, client);
      const row = (await screen.findByText('Flour')).closest('label') as HTMLElement;
      server.use(http.get(LIST, () => HttpResponse.error()));
      setOnline(false);
      await userEvent.click(within(row).getByRole('checkbox'));

      expect(await screen.findByText('shopping_list.waiting_to_sync')).toBeInTheDocument();
      expect(window.localStorage).toHaveLength(1);
      client.clear();
    });

    it('sends it after a reload, even when another page is open', async () => {
      const { unmount } = await tickFlourOffline();
      unmount();
      setOnline(true);

      renderPage(<p>Another page</p>);

      await waitFor(() => {
        expect(put).toHaveBeenCalledTimes(1);
      });
      await waitFor(() => {
        expect(window.localStorage).toHaveLength(0);
      });
    });
  });

  it('returns a row to the list with the extra amount when more is needed', async () => {
    const short = { productId: 'p-1', productName: 'Flour', unit: 'g', isChecked: false };
    items = [{ ...short, totalAmount: 2000, checkedAmount: 1200 } as (typeof seed)[number]];
    renderPage();
    expect(await screen.findByText(/shopping_list.more_needed/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('never reads "0 more" for a small shortfall in a coarse unit', async () => {
    const row = { productId: 'p-1', productName: 'Flour', unit: 'kg', isChecked: false };
    items = [{ ...row, totalAmount: 2.23, checkedAmount: 2.19 } as (typeof seed)[number]];
    renderPage();
    expect(
      await screen.findByText('shopping_list.more_needed: 0.04 kg / 2.19 kg'),
    ).toBeInTheDocument();
  });

  it('does not show an unsaved tick as bought when more is needed now', async () => {
    const key = 'home-system-shopping-local:home-1:' + range();
    window.localStorage.setItem(key, JSON.stringify({ 'p-1|g': 500 }));
    server.use(http.put(`${LIST}/checks`, () => new HttpResponse(null, { status: 500 })));
    renderPage();
    expect(await screen.findByText('shopping_list.saved_locally')).toBeInTheDocument();
    expect(screen.getByText(/shopping_list.more_needed/)).toBeInTheDocument();
    expect(screen.getByTestId('shopping-list-progress')).toHaveTextContent('1/3');
  });

  it('does not count a meal eaten since an unsaved tick as bought for another meal', async () => {
    const key = 'home-system-shopping-local:home-1:' + range();
    window.localStorage.setItem(key, JSON.stringify({ 'p-1|g': { amount: 100, eatenAmount: 0 } }));
    const row = { productId: 'p-1', productName: 'Flour', unit: 'g', isChecked: false };
    items = [{ ...row, totalAmount: 50, eatenAmount: 100 } as (typeof seed)[number]];
    server.use(http.put(`${LIST}/checks`, () => new HttpResponse(null, { status: 500 })));
    renderPage();
    expect(await screen.findByText('shopping_list.saved_locally')).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.queryByText(/shopping_list.more_needed/)).not.toBeInTheDocument();
  });

  it('keeps entries separate per household and range', async () => {
    window.localStorage.setItem('home-system-shopping-local:other:' + range(), '{"p-1|g":true}');
    renderPage();
    await screen.findByText('Flour');
    expect(screen.queryByText('shopping_list.saved_locally')).not.toBeInTheDocument();
    expect(screen.getByTestId('shopping-list-progress')).toHaveTextContent('1/3');
  });

  it('unchecks everything', async () => {
    renderPage();
    await userEvent.click(await screen.findByTestId('shopping-list-uncheck-all'));
    await waitFor(() => {
      expect(screen.getByTestId('shopping-list-progress')).toHaveTextContent('0/3');
    });
  });

  it('shows the empty state', async () => {
    server.use(http.get(LIST, () => HttpResponse.json([])));
    renderPage();
    expect(await screen.findByText('shopping_list.empty_title')).toBeInTheDocument();
  });

  it('shows an error with retry', async () => {
    server.use(http.get(LIST, () => new HttpResponse(null, { status: 500 })));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('shopping_list.title');
    expect(
      screen.getByRole('button', { name: 'common.load_error.retry: shopping_list.title' }),
    ).toBeInTheDocument();
  });

  it('lets a guest read the list but not tick it', async () => {
    renderPage(undefined, undefined, 'Guest');

    expect(await screen.findByText('Flour')).toBeInTheDocument();
    expect(screen.getByText('Eggs')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('shopping-list-uncheck-all')).not.toBeInTheDocument();
  });

  it('says that the permission is missing when a tick is refused, and does not keep it', async () => {
    server.use(
      http.put(`${LIST}/checks`, () => HttpResponse.json({ status: 403 }, { status: 403 })),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('checkbox', { name: /Flour/ }));

    expect(await screen.findByText('common.forbidden_action')).toBeInTheDocument();
    expect(screen.queryByText('shopping_list.saved_locally')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Flour/ })).not.toBeChecked();
    expect(Object.keys(window.localStorage)).toHaveLength(0);
  });

  it.each(['Guest', 'Adult'])('keeps the ticks of somebody else for a refused %s', async (role) => {
    const key = `home-system-shopping-local:home-1:${range()}`;
    const kept = JSON.stringify({ 'p-1|g': 1200 });
    window.localStorage.setItem(key, kept);
    let sent = 0;
    server.use(
      http.put(`${LIST}/checks`, () => {
        sent += 1;
        return new HttpResponse(null, { status: 403 });
      }),
    );
    renderPage(undefined, undefined, role);

    await screen.findByText('Flour');
    // The sync sends at once, so a guest's request would be there by now.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sent).toBe(role === 'Guest' ? 0 : 1);
    expect(window.localStorage.getItem(key)).toBe(kept);
  });
});
