/** #997: a page number past the end of a list kept in the address. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import ProductList from './products/ProductList';
import RecipeList from './recipes/RecipeList';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@shared/context/ToastContext', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'user-1' } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const item = (i: number) => ({
  id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
  name: `Item ${String(i)}`,
  caloriesPer100g: 100,
  proteinPer100g: 1,
  carbsPer100g: 1,
  fatPer100g: 1,
  fiberPer100g: 1,
  defaultUnit: 'g',
  densityGramsPerMl: null,
  gramPerPiece: null,
  visibility: 'Household',
  canEdit: true,
  servings: 1,
  calories: 100,
  protein: 1,
  carbs: 1,
  fat: 1,
  fiber: 1,
  createdAt: '2026-01-01T00:00:00Z',
});

/** Serves `total` rows of `kind` as the API pages them, and notes the page of every request. */
function serve(
  kind: 'products' | 'recipes',
  total: () => number,
  wait = 0,
  first: Promise<void> = Promise.resolve(),
) {
  const asked: number[] = [];
  server.use(
    http.get(`${BASE}/api/v1/${kind}`, async ({ request }) => {
      const params = new URL(request.url).searchParams;
      const page = Number(params.get('Page'));
      const size = Number(params.get('PageSize'));
      // One row is the caller's own.
      const count = params.get('Search') ? 0 : params.get('OnlyMine') === 'true' ? 1 : total();
      asked.push(page);
      // The answer for the page past the end comes at once, the one that replaces it later.
      if (asked.length > 1) await delay(wait);
      else await first;
      const rows = Math.max(0, Math.min(size, count - (page - 1) * size));
      return HttpResponse.json({
        items: Array.from({ length: rows }, (_, i) => item((page - 1) * size + i + 1)),
        page,
        pageSize: size,
        totalCount: count,
        totalPages: Math.ceil(count / size),
      });
    }),
  );
  return asked;
}

function renderList(
  kind: 'products' | 'recipes',
  query: string,
  entries: string[] = ['/other', `/list${query}`],
) {
  const router = createMemoryRouter(
    [
      { path: '/other', element: <p>Other page</p> },
      { path: '/list', element: kind === 'products' ? <ProductList /> : <RecipeList /> },
    ],
    { initialEntries: entries, initialIndex: entries.length - 1 },
  );
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <HouseholdWrapper>
        <RouterProvider router={router} />
      </HouseholdWrapper>
    </Wrapper>,
  );
  return router;
}

const EMPTY = {
  products: {
    title: 'products.no_products_found',
    first: 'products.add_first_product',
  },
  recipes: {
    title: 'recipes.no_recipes_found',
    first: 'recipes.create_first_recipe',
  },
};

describe.each(['products', 'recipes'] as const)('%s list past its last page', (kind) => {
  const shown = (name: string) => screen.findAllByText(name);

  it('goes to the last page, with no empty list or pager on the way', async () => {
    const asked = serve(kind, () => 73, 100);
    const router = renderList(kind, '?page=99');

    await waitFor(() => {
      expect(router.state.location.search).toBe('?page=3');
    });
    expect(screen.queryByText(EMPTY[kind].title)).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY[kind].first)).not.toBeInTheDocument();
    expect(screen.queryByText('common.showing_range')).not.toBeInTheDocument();

    await shown('Item 51');
    expect(asked).toEqual([99, 3]);
    expect(screen.getByText('common.showing_range')).toBeInTheDocument();
  });

  it('adds no history entry, so Back leaves the list', async () => {
    serve(kind, () => 73);
    const router = renderList(kind, '?page=99');
    await shown('Item 51');

    await act(() => router.navigate(-1));

    expect(router.state.location.pathname).toBe('/other');
  });

  it('shows a truly empty list as empty, on page 1', async () => {
    const asked = serve(kind, () => 0);
    const router = renderList(kind, '?page=99');

    expect(await screen.findByText(EMPTY[kind].first)).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
    // The request for page 1 may still be on its way when the empty list shows.
    await waitFor(() => {
      expect(asked).toEqual([99, 1]);
    });
  });

  it('shows a search without results as one, on page 1', async () => {
    const asked = serve(kind, () => 73);
    const router = renderList(kind, '?search=zzz&page=4');

    expect(await screen.findByText('products.clear_filters')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?search=zzz');
    await waitFor(() => {
      expect(asked).toEqual([4, 1]);
    });
  });

  it.each(['0', '-1', 'abc'])('reads page "%s" as the first', async (page) => {
    const asked = serve(kind, () => 73);
    renderList(kind, `?page=${page}`);

    await shown('Item 1');
    expect(asked).toEqual([1]);
  });

  it('does not judge a page by the count of the list it replaces', async () => {
    serve(kind, () => 73, 100);
    const router = renderList(kind, '', ['/list?page=3', '/list?filter=mine']);
    await shown('Item 1');

    // The one row stays on screen while page 3 of the full list is loading.
    await act(() => router.navigate(-1));

    await shown('Item 51');
    expect(router.state.location.search).toBe('?page=3');
  });

  it('keeps what is typed while it goes to the last page', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    serve(kind, () => 73, 0, held);
    const router = renderList(kind, '?page=99');
    const field = screen.getByRole('textbox');

    await userEvent.type(field, 'zz');
    answer();

    await waitFor(() => {
      expect(router.state.location.search).toBe('?search=zz');
    });
    expect(field).toHaveValue('zz');
  });
});

describe('products list that shrinks', () => {
  it('steps back once when the last row of the last page is deleted', async () => {
    let total = 26;
    const asked = serve('products', () => total);
    server.use(
      http.delete(`${BASE}/api/v1/products/:id`, () => {
        total = 25;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const router = renderList('products', '?page=2');
    await screen.findAllByText('Item 26');

    const [menu] = screen.getAllByRole('button', { name: 'common.actions' });
    if (!menu) throw new Error('The list has no row menu');
    await userEvent.click(menu);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'common.delete' }));
    await userEvent.click(screen.getByRole('button', { name: 'products.delete_dialog.confirm' }));

    await screen.findAllByText('Item 25');
    expect(router.state.location.search).toBe('');
    expect(asked).toEqual([2, 2, 1]);
  });
});
