import { act, fireEvent, render, screen } from '@testing-library/react';
import { lazy, Suspense, use } from 'react';
import {
  createBrowserRouter,
  createMemoryRouter,
  RouterProvider,
  useLocation,
} from 'react-router-dom';

import { useListLocation } from './useListLocation';

import type { RouteObject } from 'react-router-dom';

// Holds the next address in its transition, as a slow render does in the app.
let held: { search: string; promise: Promise<void> } | null = null;

function holdAddress(search: string) {
  let resolve: () => void = () => undefined;
  held = {
    search,
    promise: new Promise<void>((done) => {
      resolve = done;
    }),
  };
  return async () => {
    await act(async () => {
      resolve();
      await Promise.resolve();
    });
    // React retries the held render on a timer of its own.
    await pause(0);
  };
}

function Gate() {
  const { search } = useLocation();
  if (held?.search === search) use(held.promise);
  return null;
}

function List() {
  const { search, debouncedSearch, setSearch, setPage, setPageSize, update } = useListLocation();
  return (
    <>
      <input
        aria-label="Search"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
        }}
      />
      <output aria-label="Results for">{debouncedSearch}</output>
      <button
        onClick={() => {
          update({ search: null, filter: null, page: null });
        }}
      >
        Clear
      </button>
      <button
        onClick={() => {
          update({ filter: 'mine', page: null });
        }}
      >
        Mine
      </button>
      <button
        onClick={() => {
          update({ sort: 'fat', page: null });
        }}
      >
        Sort
      </button>
      <button
        onClick={() => {
          setPage(4);
        }}
      >
        Page 4
      </button>
      <button
        onClick={() => {
          setPageSize(50);
        }}
      >
        Show 50
      </button>
      <Suspense fallback={null}>
        <Gate />
      </Suspense>
    </>
  );
}

const routes: RouteObject[] = [
  { path: '/list', element: <List /> },
  { path: '/other', element: <p>Other page</p> },
];

function renderList(...entries: string[]) {
  const router = createMemoryRouter(routes, { initialEntries: entries });
  render(<RouterProvider router={router} />);
  return router;
}

const field = () => screen.getByRole('textbox', { name: 'Search' });
const results = () => screen.getByRole('status', { name: 'Results for' });

// Awaited, because a keystroke can meet a render that is being held.
async function type(value: string) {
  await act(async () => {
    fireEvent.change(field(), { target: { value } });
    await Promise.resolve();
  });
}

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
    await Promise.resolve();
  });
}

async function pause(ms = 300) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

// The memory router fires no popstate.
function renderBrowserList(url: string) {
  window.history.replaceState(null, '', url);
  const router = createBrowserRouter(routes);
  render(<RouterProvider router={router} />);
  return router;
}

async function back() {
  await act(async () => {
    const popped = new Promise((resolve) => {
      window.addEventListener('popstate', resolve, { once: true });
    });
    window.history.back();
    // jsdom traverses the history on a timer.
    await vi.advanceTimersByTimeAsync(50);
    await popped;
  });
}

const address = (router: ReturnType<typeof renderList>) =>
  Object.fromEntries(new URLSearchParams(router.state.location.search));

describe('useListLocation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    held = null;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the typed text at once and writes it to the address after a pause', async () => {
    const router = renderList('/list');

    await type('a');
    await pause(299);
    await type('ab');
    await pause(299);

    expect(field()).toHaveValue('ab');
    expect(address(router)).toEqual({});
    expect(results()).toHaveTextContent('');

    await pause(1);

    expect(address(router)).toEqual({ search: 'ab' });
    expect(results()).toHaveTextContent('ab');
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('keeps what is typed while its own write is still being rendered', async () => {
    const router = renderList('/list');
    const release = holdAddress('?search=ab');

    await type('ab');
    await pause();
    await type('abc');

    expect(field()).toHaveValue('abc');

    await release();

    expect(results()).toHaveTextContent('ab');
    expect(field()).toHaveValue('abc');
    await pause();
    expect(address(router)).toEqual({ search: 'abc' });
    expect(field()).toHaveValue('abc');
  });

  it('follows Back, Forward and a link that changes the search', async () => {
    const router = renderList('/list?search=oat', '/list?search=rice');
    expect(field()).toHaveValue('rice');

    await act(() => router.navigate(-1));
    expect(field()).toHaveValue('oat');
    expect(results()).toHaveTextContent('oat');

    await act(() => router.navigate(1));
    expect(field()).toHaveValue('rice');

    await act(() => router.navigate('/list?search=milk'));
    expect(field()).toHaveValue('milk');

    await pause();
    expect(address(router)).toEqual({ search: 'milk' });
  });

  it.each(['/list?search=egg', -1])('drops a waiting write on navigation to %s', async (to) => {
    const router = renderList('/list?page=2', '/list');
    await type('abc');

    // The two overloads of navigate do not take the union.
    await act(() => (typeof to === 'number' ? router.navigate(to) : router.navigate(to)));
    const expected = typeof to === 'number' ? '' : 'egg';
    expect(field()).toHaveValue(expected);

    await pause();
    expect(field()).toHaveValue(expected);
    expect(address(router)).toEqual(typeof to === 'number' ? { page: '2' } : { search: 'egg' });
  });

  it('drops a waiting first search on a link to the same list', async () => {
    const router = renderList('/list');
    await type('oat');

    await act(() => router.navigate('/list'));

    expect(field()).toHaveValue('');
    await pause();
    expect(address(router)).toEqual({});
  });

  it('keeps the typed text when a sort overtakes a held write', async () => {
    const router = renderList('/list');
    holdAddress('?search=a');
    await type('a');
    await pause();
    await type('ab');

    const release = holdAddress('?sort=fat&search=ab');
    await press('Sort');
    await type('abc');
    await release();

    expect(field()).toHaveValue('abc');
    await pause();
    expect(address(router)).toEqual({ sort: 'fat', search: 'abc' });
  });

  it.each(['', '?search=oat'])(
    'clears at once from "%s" and does not write the old text back',
    async (query) => {
      const router = renderList(`/list${query}`);
      await type('oats');

      await press('Clear');

      expect(field()).toHaveValue('');
      await pause();
      expect(field()).toHaveValue('');
      expect(address(router)).toEqual({});

      await type('rye');
      await pause();
      expect(address(router)).toEqual({ search: 'rye' });
    },
  );

  it.each([
    ['Mine', { filter: 'mine' }],
    ['Sort', { sort: 'fat' }],
    ['Show 50', { pageSize: '50' }],
    ['Page 4', {}],
  ])('keeps the waiting search and %s together, on page 1', async (button, expected) => {
    const router = renderList('/list?page=3');
    await type('oat');

    await press(button);
    await pause();

    expect(address(router)).toEqual({ ...expected, search: 'oat' });
    expect(field()).toHaveValue('oat');
  });

  it('keeps a filter that has not rendered yet when the pause ends', async () => {
    const router = renderList('/list');
    const release = holdAddress('?filter=mine');

    await press('Mine');
    await type('oat');
    await pause();

    expect(address(router)).toEqual({ filter: 'mine' });

    await release();
    await pause();
    expect(address(router)).toEqual({ filter: 'mine', search: 'oat' });
  });

  it('keeps a waiting search on the entry that a filter click leaves behind', async () => {
    const router = renderList('/list');
    await type('oat');
    await press('Mine');

    await act(() => router.navigate(-1));

    expect(address(router)).toEqual({ search: 'oat' });
    expect(field()).toHaveValue('oat');
  });

  it('adds no history entry for a page click that a waiting search overrides', async () => {
    const router = renderList('/other', '/list?page=3');
    await type('oat');
    await press('Page 4');

    await act(() => router.navigate(-1));

    expect(router.state.location.pathname).toBe('/other');
  });

  it('keeps the search on Back after a filter click in a browser', async () => {
    const router = renderBrowserList('/list');
    await type('oat');
    await press('Mine');

    await back();

    expect(window.location.search).toBe('?search=oat');
    expect(field()).toHaveValue('oat');
    router.dispose();
  });

  it('resets the page when the search changes', async () => {
    const router = renderList('/list?search=oat&page=3&sort=fat');

    await type('');
    await pause();

    expect(address(router)).toEqual({ sort: 'fat' });
  });

  it('leaves the next address alone after the page is left', async () => {
    const router = renderList('/list');
    await type('oat');

    await act(() => router.navigate('/other'));
    await pause();

    expect(screen.getByText('Other page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/other');
    expect(address(router)).toEqual({});
  });

  it('writes what is typed after Back from a filter that has not rendered yet', async () => {
    const router = renderBrowserList('/list');
    holdAddress('?filter=mine');

    await press('Mine');
    await back();
    await type('oat');
    await pause();

    expect(window.location.search).toBe('?search=oat');
    expect(results()).toHaveTextContent('oat');
    router.dispose();
  });

  it('keeps the search after Back from a clear that has not rendered yet', async () => {
    const router = renderBrowserList('/list?search=oat');
    holdAddress('');

    await press('Clear');
    await back();
    await pause();

    expect(field()).toHaveValue('oat');
    expect(window.location.search).toBe('?search=oat');
    router.dispose();
  });

  it('leaves the next address alone while the next page is still loading', async () => {
    window.history.replaceState(null, '', '/list');
    const Slow = lazy(() => new Promise<never>(() => undefined));
    const wrap = (page: React.ReactNode) => <Suspense fallback={null}>{page}</Suspense>;
    const router = createBrowserRouter([
      { path: '/list', element: wrap(<List />) },
      { path: '/slow', element: wrap(<Slow />) },
    ]);
    render(<RouterProvider router={router} />);
    await type('oat');

    await act(() => router.navigate('/slow'));
    expect(field()).toBeVisible();
    await pause();

    expect(window.location.pathname).toBe('/slow');
    expect(window.location.search).toBe('');

    await back();
    expect(field()).toHaveValue('');
    await type('rye');
    await pause();
    expect(window.location.search).toBe('?search=rye');
    router.dispose();
  });
});
