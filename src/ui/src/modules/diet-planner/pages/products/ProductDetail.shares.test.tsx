import { dietPlannerModule } from '@modules/diet-planner';
import { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import ProductDetail from './ProductDetail';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('@shared/context/ToastContext', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const id = '44444444-4444-4444-4444-444444444444';

beforeAll(() => {
  initI18n([dietPlannerModule]);
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe('ProductDetail macro shares', () => {
  it.each([
    ['en', 'Share of energy', 'Macro balance by energy: protein 15%, carbohydrates 67%, fat 18%'],
    [
      'pl',
      'Udział w energii',
      'Udział makroskładników w energii: białko 15%, węglowodany 67%, tłuszcz 18%',
    ],
  ])('are by energy, and the page says so (%s)', async (language, caption, description) => {
    await i18n.changeLanguage(language);
    server.use(
      http.get('http://localhost:5050/api/v1/products/:id', () =>
        HttpResponse.json({
          id,
          name: 'Muesli',
          calories: 445,
          protein: 17,
          carbs: 74,
          fat: 9,
          fiber: 8,
          defaultUnit: 'g',
          isOwner: true,
        }),
      ),
    );
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <MemoryRouter initialEntries={[`/products/${id}`]}>
          <Routes>
            <Route path="/products/:id" element={<ProductDetail />} />
          </Routes>
        </MemoryRouter>
      </Wrapper>,
    );

    const bar = await screen.findByRole('img', { name: description });
    expect(screen.getByText(caption)).toBeInTheDocument();
    expect(screen.getByText('(15%)')).toBeInTheDocument();
    expect(screen.getByText('(67%)')).toBeInTheDocument();
    expect(screen.getByText('(18%)')).toBeInTheDocument();
    const widths = Array.from(bar.children, (segment) =>
      Math.round(Number((segment as HTMLElement).style.flexGrow)),
    );
    expect(widths).toEqual([15, 67, 18]);
  });
});
