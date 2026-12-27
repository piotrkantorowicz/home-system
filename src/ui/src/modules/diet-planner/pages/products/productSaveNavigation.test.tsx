/**
 * The form leaves the screen as soon as the product is saved, also when the next page is slow to load.
 */
import { ToastProvider } from '@shared/context/ToastContext';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { use } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom';

import ProductCreate from './ProductCreate';
import ProductEdit from './ProductEdit';

import { SuspenseWrapper } from '@/app/SuspenseWrapper';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const PRODUCTS = '/diet-planner/products';
const PRODUCT_ID = '11111111-1111-1111-1111-111111111111';

/** Like the app: a layout around the pages, and a Suspense boundary for each route. */
function renderAt(path: string) {
  const nextPage = Promise.withResolvers<undefined>();
  function NextPage() {
    use(nextPage.promise);
    return <p>Next page</p>;
  }
  const page = (element: React.ReactNode) => <SuspenseWrapper>{element}</SuspenseWrapper>;
  const router = createMemoryRouter(
    [
      {
        element: <Outlet />,
        children: [
          { path: PRODUCTS, element: page(<NextPage />) },
          { path: `${PRODUCTS}/new`, element: page(<ProductCreate />) },
          { path: `${PRODUCTS}/:id`, element: page(<NextPage />) },
          { path: `${PRODUCTS}/:id/edit`, element: page(<ProductEdit />) },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </Wrapper>,
  );
  return {
    showNextPage: () =>
      act(async () => {
        nextPage.resolve(undefined);
        await nextPage.promise;
      }),
  };
}

describe('Saving a product while the next page is slow', () => {
  it('takes the new product form off the screen', async () => {
    const { showNextPage } = renderAt(`${PRODUCTS}/new`);
    await userEvent.type(screen.getByLabelText('product_form.name_label'), 'Oats');
    for (const field of ['calories', 'protein', 'carbs', 'fat']) {
      await userEvent.type(screen.getByLabelText(`product_form.${field}_label`), '1');
    }
    await userEvent.click(screen.getByRole('button', { name: 'product_form.create_btn' }));

    expect(await screen.findByText('product_form.create_success')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create_btn|saving/ })).not.toBeInTheDocument();

    await showNextPage();
    expect(await screen.findByText('Next page')).toBeInTheDocument();
  });

  it('takes the edit form off the screen', async () => {
    const { showNextPage } = renderAt(`${PRODUCTS}/${PRODUCT_ID}/edit`);
    await userEvent.click(await screen.findByRole('button', { name: 'product_form.update_btn' }));

    expect(await screen.findByText('product_form.update_success')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /update_btn|saving/ })).not.toBeInTheDocument();

    await showNextPage();
    expect(await screen.findByText('Next page')).toBeInTheDocument();
  });
});
