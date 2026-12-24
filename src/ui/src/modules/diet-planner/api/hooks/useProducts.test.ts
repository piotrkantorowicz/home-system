import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

import { queryKeys } from '../queryKeys';

import {
  productListOptions,
  productOptions,
  useDeleteProduct,
  useProduct,
  useProducts,
} from './useProducts';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

// Silence auth logs — no real OIDC context in tests
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

describe('useProducts', () => {
  it('returns products on success', async () => {
    const { result } = renderHook(() => useProducts(), {
      wrapper: createWrapper(),
    });

    expect(result.current.isLoading).toBe(true);

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.data?.items).toHaveLength(1);
    expect(result.current.data?.items[0]?.name).toBe('Chicken Breast');
  });

  it('exposes error when API fails', async () => {
    server.use(
      http.get('http://localhost:5050/api/v1/products', () =>
        HttpResponse.json({ title: 'Server Error' }, { status: 500 }),
      ),
    );

    const { result } = renderHook(() => useProducts(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error).toBeTruthy();
  });
});

describe('productListOptions', () => {
  it('builds its key from the queryKeys factory with the defaults applied', () => {
    expect(productListOptions({ search: 'oat' }).queryKey).toEqual(
      queryKeys.products.list({
        search: 'oat',
        onlyMine: false,
        onlyIncomplete: false,
        sortBy: 'name',
        sortDescending: false,
        page: 1,
        pageSize: 50,
      }),
    );
  });
});

describe('productListOptions server params', () => {
  it('sends filter and sort to the API', async () => {
    let url = '';
    server.use(
      http.get('http://localhost:5050/api/v1/products', ({ request }) => {
        url = request.url;
        return HttpResponse.json({
          items: [],
          page: 2,
          pageSize: 25,
          totalCount: 0,
          totalPages: 0,
        });
      }),
    );
    const { result } = renderHook(
      () => useProducts({ onlyIncomplete: true, sortBy: 'protein', sortDescending: true, page: 2 }),
      { wrapper: createWrapper() },
    );
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });
    const q = new URL(url).searchParams;
    expect(q.get('OnlyIncomplete')).toBe('true');
    expect(q.get('SortBy')).toBe('protein');
    expect(q.get('SortDescending')).toBe('true');
    expect(q.get('Page')).toBe('2');
  });
});

describe('useProduct', () => {
  it('maps the DTO into the view model', async () => {
    const { result } = renderHook(() => useProduct('11111111-1111-1111-1111-111111111111'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(result.current.data?.name).toBe('Chicken Breast');
  });

  it('resolves to null when the product does not exist', async () => {
    const { result } = renderHook(() => useProduct('missing'), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(result.current.data).toBeNull();
  });

  it('shares its key with productOptions so prefetches hit the same cache entry', () => {
    expect(productOptions('p1').queryKey).toEqual(queryKeys.products.detail('p1'));
  });
});

describe('useDeleteProduct', () => {
  it('rejects with the server answer when the product is still used', async () => {
    server.use(
      http.delete('http://localhost:5050/api/v1/products/:id', () =>
        HttpResponse.json({ errors: { recipes: ['Curry'] } }, { status: 422 }),
      ),
    );

    const { result } = renderHook(() => useDeleteProduct(), { wrapper: createWrapper() });

    await expect(result.current.mutateAsync({ id: 'used' })).rejects.toMatchObject({
      errors: { recipes: ['Curry'] },
    });
  });
});
