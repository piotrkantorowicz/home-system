import { ToastProvider } from '@shared/context/ToastContext';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';

import ProductEdit from './products/ProductEdit';
import RecipeDetail from './recipes/RecipeDetail';
import RecipeEdit from './recipes/RecipeEdit';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

describe('a recipe or product that does not exist', () => {
  it.each([
    { page: 'recipe', kind: 'recipe', Page: RecipeDetail },
    { page: 'recipe form', kind: 'recipe', Page: RecipeEdit },
    { page: 'product form', kind: 'product', Page: ProductEdit },
  ])('has a $page page that says so and links back to the list', async ({ kind, Page }) => {
    server.use(
      http.get(`http://localhost:5050/api/v1/${kind}s/:id`, () =>
        HttpResponse.json(null, { status: 404 }),
      ),
    );
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <HouseholdWrapper>
          <ToastProvider>
            <MemoryRouter initialEntries={['/unknown']}>
              <Suspense fallback={<div role="status">loading</div>}>
                <Routes>
                  <Route path="/:id" element={<Page />} />
                </Routes>
              </Suspense>
            </MemoryRouter>
          </ToastProvider>
        </HouseholdWrapper>
      </Wrapper>,
    );

    expect(await screen.findByRole('heading', { name: `${kind}_detail.not_found` })).toBeVisible();
    expect(screen.getByRole('link', { name: `${kind}_detail.back` })).toHaveAttribute(
      'href',
      `/diet-planner/${kind}s`,
    );
  });
});
