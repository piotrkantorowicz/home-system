/** The real forms with the real router: which of them count as changed, and when. */
import { LeaveGuard } from '@shared/components/layout/LeaveGuard';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dietPlannerModule } from '../index';

import Profile from './Profile';
import ImportWizard from './diet-plans/ImportWizard';
import ProductCreate from './products/ProductCreate';
import ProductEdit from './products/ProductEdit';
import RecipeCreate from './recipes/RecipeCreate';
import RecipeEdit from './recipes/RecipeEdit';

import { SuspenseWrapper } from '@/app/SuspenseWrapper';
import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'alex' } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

Element.prototype.scrollIntoView = vi.fn();
const PRODUCT = '11111111-1111-1111-1111-111111111111';
const RECIPE = '11111111-1111-1111-1111-111111111111';

function renderAt(path: string) {
  const page = (element: React.ReactNode) => <SuspenseWrapper>{element}</SuspenseWrapper>;
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <LeaveGuard />
            <Link to="/elsewhere">Elsewhere</Link>
            <Outlet />
          </>
        ),
        children: [
          { path: '/elsewhere', element: <h1>Elsewhere page</h1> },
          { path: '/profile', element: page(<Profile />) },
          { path: '/products/new', element: page(<ProductCreate />) },
          { path: '/products/:id/edit', element: page(<ProductEdit />) },
          { path: '/recipes/new', element: page(<RecipeCreate />) },
          { path: '/recipes/:id/edit', element: page(<RecipeEdit />) },
          { path: '/import', element: page(<ImportWizard />) },
          { path: '/diet-planner/products', element: <h1>Product list</h1> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <ToastProvider>
        <HouseholdWrapper myRole="Owner">
          <RouterProvider router={router} />
        </HouseholdWrapper>
      </ToastProvider>
    </Wrapper>,
  );
}

const leave = () => userEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));

beforeEach(() => {
  initI18n([dietPlannerModule]);
});

describe('Leaving a form', () => {
  it.each([
    ['/products/new', /^Create|^Save|^Add/],
    [`/products/${PRODUCT}/edit`, /^Update|^Save/],
    ['/recipes/new', /^Create|^Save/],
    [`/recipes/${RECIPE}/edit`, /^Update|^Save/],
    ['/profile#profile', /^Save/],
    ['/profile#goals', /^Save/],
    ['/profile#meal-times', /^Save/],
    ['/profile#water', /^Save/],
    ['/profile#reminders', /^Save/],
  ])('%s: untouched, it asks nothing', async (path, save) => {
    renderAt(path);
    await screen.findAllByRole('button', { name: save });
    await leave();
    expect(await screen.findByRole('heading', { name: 'Elsewhere page' })).toBeInTheDocument();
  });

  it('asks before switching settings tabs with a changed goal', async () => {
    renderAt('/profile#goals');
    const [first] = await screen.findAllByRole('spinbutton');
    if (!first) throw new Error('The goals form has no number field');
    await userEvent.clear(first);
    await userEvent.type(first, '1234');
    await userEvent.click(screen.getByRole('link', { name: 'Water' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(first).toHaveValue(1234);
    await userEvent.click(screen.getByRole('link', { name: 'Water' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(first).not.toBeInTheDocument();
  });

  it('asks about a started product, and not after it was saved', async () => {
    renderAt('/products/new');
    await userEvent.type(await screen.findByLabelText(/name/i), 'Oats');
    await leave();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    for (const number of screen.getAllByRole('spinbutton').slice(0, 4))
      await userEvent.type(number, '1');
    await userEvent.click(screen.getByRole('button', { name: /^Create|^Save|^Add/ }));
    expect(await screen.findByRole('heading', { name: 'Product list' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('asks when only the product of an ingredient was changed', async () => {
    server.use(
      http.get('http://localhost:5050/api/v1/products', () =>
        HttpResponse.json({
          items: [{ id: '22222222-2222-2222-2222-222222222222', name: 'Oats', defaultUnit: 'g' }],
          page: 1,
          pageSize: 10,
          totalCount: 1,
          totalPages: 1,
        }),
      ),
    );
    renderAt(`/recipes/${RECIPE}/edit`);
    await userEvent.click(await screen.findByDisplayValue('Chicken Breast'));
    await userEvent.click(await screen.findByRole('option', { name: 'Oats' }));
    await leave();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(screen.getByDisplayValue('Oats')).toBeInTheDocument();
  });

  it('asks about a pasted plan, and not after it was imported', async () => {
    renderAt('/import');
    fireEvent.change(await screen.findByLabelText('Diet plan JSON'), {
      target: { value: '{"products":[],"recipes":[],"schedule":[]}' },
    });
    await leave();
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Import 2 meals' }));
    await screen.findByText('Import complete');
    await leave();
    expect(await screen.findByRole('heading', { name: 'Elsewhere page' })).toBeInTheDocument();
  });
});
