import { render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';

import ProductDetail from './ProductDetail';

import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('@shared/context/ToastContext', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key} ${JSON.stringify(opts)}` : key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@modules/diet-planner/unitLabel', () => ({ unitLabel: (u: string) => u }));

const product = {
  id: 'p1',
  name: 'Rolled oats',
  caloriesPer100g: 1379,
  proteinPer100g: 13.5,
  carbsPer100g: 67.7,
  fatPer100g: 6.9,
  fiberPer100g: 10.1,
  defaultUnit: 'g',
  densityGramsPerMl: null,
  gramPerPiece: null,
  isOwner: true,
  visibility: 'Household',
  canEdit: true,
};

// The page reads the product through useSuspenseQuery(productOptions(id)); the mocked
// options resolve from this variable so each test can pick the loaded state.
const state: { data: unknown } = { data: product };

vi.mock('@modules/diet-planner/api/hooks/useProducts', () => ({
  productOptions: (id: string) => ({
    queryKey: ['products', id],
    queryFn: () => Promise.resolve(state.data),
  }),
  useDeleteProduct: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

function renderAt() {
  const Wrapper = createWrapper();
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/diet-planner/products/p1']}>
        <Suspense fallback={<div role="status">loading</div>}>
          <Routes>
            <Route path="/diet-planner/products/:id" element={<ProductDetail />} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </Wrapper>,
  );
}

describe('ProductDetail', () => {
  it('renders the product name and a breadcrumb back to the list', async () => {
    renderAt();

    expect(await screen.findByRole('heading', { name: 'Rolled oats' })).toBeInTheDocument();
    const crumb = screen.getByRole('link', { name: 'products.title' });
    expect(crumb).toHaveAttribute('href', '/diet-planner/products');
  });

  it('shows the macro rows with gram values and a thin-space calorie figure', async () => {
    renderAt();

    expect((await screen.findAllByText('13.5 g')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('67.7 g').length).toBeGreaterThan(0);

    // formatNumber groups thousands with U+202F; RTL normalizes it to a plain space
    expect(screen.getByText(/1\s379/)).toBeInTheDocument();
  });

  it('says that the product is missing and links back to the list', async () => {
    state.data = null;
    renderAt();
    expect(
      await screen.findByRole('heading', { name: 'product_detail.not_found' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'product_detail.back' })).toHaveAttribute(
      'href',
      '/diet-planner/products',
    );
    state.data = product;
  });

  it('shows the visibility badge and the edit controls for an editor', async () => {
    renderAt();
    expect(await screen.findByText('visibility.Household')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'common.edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.delete' })).toBeInTheDocument();
  });

  it('hides edit and delete when the caller cannot change the product', async () => {
    state.data = { ...product, isOwner: false, canEdit: false };
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Rolled oats' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'common.edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'common.delete' })).not.toBeInTheDocument();
    state.data = product;
  });
});
