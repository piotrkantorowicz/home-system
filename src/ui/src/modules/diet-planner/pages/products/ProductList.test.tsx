import { QueryClient } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';

import ProductList from './ProductList';

import { HouseholdWrapper } from '@/test/utils/householdWrapper';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key} ${JSON.stringify(opts)}` : key,
  }),
}));
vi.mock('@shared/context/ToastContext', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock('@modules/diet-planner/unitLabel', () => ({ unitLabel: (u: string) => u }));
const productFetch = vi.fn(() => Promise.resolve(null));
const useProductsSpy = vi.fn();

vi.mock('@modules/diet-planner/api/hooks/useProducts', () => ({
  useDeleteProduct: () => ({ mutateAsync: vi.fn(), isPending: false }),
  productOptions: (id: string) => ({ queryKey: ['products', id], queryFn: productFetch }),
  useProducts: (params: unknown) => {
    useProductsSpy(params);
    return {
      isLoading: false,
      error: null,
      data: {
        totalCount: 2,
        items: [
          {
            id: 'a',
            name: 'Chicken breast',
            caloriesPer100g: 165,
            proteinPer100g: 31,
            carbsPer100g: 0,
            fatPer100g: 3.6,
            fiberPer100g: 0,
            defaultUnit: 'g',
            isOwner: true,
            visibility: 'Public',
            canEdit: true,
          },
          {
            id: 'b',
            name: 'Mystery powder',
            caloriesPer100g: null,
            proteinPer100g: null,
            carbsPer100g: null,
            fatPer100g: null,
            defaultUnit: 'g',
            isOwner: false,
            visibility: 'Household',
            canEdit: false,
          },
          {
            id: 'c',
            name: 'Cooking oil',
            caloriesPer100g: 884,
            proteinPer100g: 0,
            carbsPer100g: 0,
            fatPer100g: 100,
            fiberPer100g: 0,
            defaultUnit: 'ml',
            densityGramsPerMl: null,
            isOwner: true,
            visibility: 'Private',
            canEdit: true,
          },
        ],
      },
    };
  },
}));

function renderList(myRole = 'Owner', route = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = createWrapper(queryClient);
  const view = render(
    <Wrapper>
      <HouseholdWrapper myRole={myRole}>
        <MemoryRouter initialEntries={[route]}>
          <ProductList />
        </MemoryRouter>
      </HouseholdWrapper>
    </Wrapper>,
  );
  return { ...view, queryClient };
}

// jsdom applies no container queries, so both layouts are in the DOM: scope every row query.
const table = () => within(screen.getByRole('table'));
const list = () => within(screen.getByRole('list', { name: 'products.title' }));

describe('ProductList', () => {
  beforeEach(() => {
    productFetch.mockClear();
  });

  it('prefetches the product detail when a row link is hovered', async () => {
    const { queryClient } = renderList();

    await userEvent.hover(table().getByRole('link', { name: 'Chicken breast' }));

    expect(productFetch).toHaveBeenCalledOnce();
    expect(queryClient.getQueryState(['products', 'a'])).toBeDefined();
  });

  it('flags a product with missing macros as incomplete', () => {
    renderList();
    expect(table().getByText('products.incomplete_badge')).toBeInTheDocument();
    expect(table().getByText('Chicken breast')).toBeInTheDocument();
  });

  it('requests server-side incomplete filtering and resets paging', async () => {
    renderList('Owner', '/?page=3');
    await userEvent.click(screen.getByRole('radio', { name: 'products.filter_incomplete' }));
    const last = useProductsSpy.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(last).toMatchObject({ onlyIncomplete: true, onlyMine: false, page: 1 });
  });

  it('requests the Mine filter from the server', async () => {
    renderList();
    await userEvent.click(screen.getByRole('radio', { name: 'products.only_mine' }));
    expect(useProductsSpy.mock.calls.at(-1)?.[0]).toMatchObject({ onlyMine: true });
  });

  it('sorts via the header: ascending, then descending, back to page 1', async () => {
    renderList('Owner', '/?page=2');
    await userEvent.click(screen.getByRole('button', { name: /products\.sort_by.*calories/ }));
    expect(useProductsSpy.mock.calls.at(-1)?.[0]).toMatchObject({
      sortBy: 'calories',
      sortDescending: false,
      page: 1,
    });
    await userEvent.click(screen.getByRole('button', { name: /products\.sort_by.*calories/ }));
    expect(useProductsSpy.mock.calls.at(-1)?.[0]).toMatchObject({
      sortBy: 'calories',
      sortDescending: true,
    });
    expect(screen.getByRole('columnheader', { name: /products\.table\.calories/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('shows dashes for null nutrition, never zero', () => {
    renderList();
    const row = table().getByRole('row', { name: /Mystery powder/ });
    expect(row.textContent).toContain('–');
  });

  it('flags ml products without density instead of relabelling per 100 ml', () => {
    renderList();
    expect(table().getByText('products.no_density')).toBeInTheDocument();
  });

  it('shows Private and Public badges but not the Household default', () => {
    renderList();
    expect(table().getByText('visibility.Public')).toBeInTheDocument();
    expect(table().getByText('visibility.Private')).toBeInTheDocument();
    expect(table().queryByText('visibility.Household')).not.toBeInTheDocument();
  });

  it('offers edit and delete only on products the caller can edit', async () => {
    renderList();
    const [editable, readOnly] = table().getAllByRole('button', { name: 'common.actions' });
    if (!editable || !readOnly) throw new Error('expected an actions menu per item');

    await userEvent.click(readOnly);
    expect(screen.queryByRole('menuitem', { name: 'common.edit' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(editable);
    expect(await screen.findByRole('menuitem', { name: 'common.edit' })).toBeInTheDocument();
  });

  it('hides the add-product button from a guest', () => {
    renderList('Guest');
    expect(screen.queryByText('products.add_product')).not.toBeInTheDocument();
  });

  it('shows name, kcal, macros, unit and badges in the narrow-screen rows', () => {
    renderList();
    const [chicken, powder, oil] = list().getAllByRole('listitem');
    if (!chicken || !powder || !oil) throw new Error('expected a row per product');

    expect(within(chicken).getByRole('link', { name: 'Chicken breast' })).toBeInTheDocument();
    expect(chicken).toHaveTextContent('165 kcal');
    expect(chicken).toHaveTextContent('products.table.protein 31');
    expect(within(chicken).getByText('visibility.Public')).toBeInTheDocument();
    expect(within(powder).getByText('products.incomplete_badge')).toBeInTheDocument();
    expect(within(oil).getByText('products.no_density')).toBeInTheDocument();
  });

  it('sorts from the narrow-screen controls', async () => {
    renderList('Owner', '/?page=2');

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'products.sort_label' }),
      'protein',
    );
    expect(useProductsSpy.mock.calls.at(-1)?.[0]).toMatchObject({
      sortBy: 'protein',
      sortDescending: false,
      page: 1,
    });

    await userEvent.click(screen.getByRole('button', { name: 'products.sort_descending' }));
    expect(useProductsSpy.mock.calls.at(-1)?.[0]).toMatchObject({
      sortBy: 'protein',
      sortDescending: true,
    });
  });

  it('deletes through the narrow-screen row menu', async () => {
    renderList();
    const [menu] = list().getAllByRole('button', { name: 'common.actions' });
    if (!menu) throw new Error('expected a row menu');

    await userEvent.click(menu);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'common.delete' }));

    expect(screen.getByRole('dialog')).toHaveTextContent('products.delete_dialog.title');
  });
});
