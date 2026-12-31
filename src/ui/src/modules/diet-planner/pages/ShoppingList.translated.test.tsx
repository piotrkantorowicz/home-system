import { dietPlannerModule } from '@modules/diet-planner';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';

import { captureDownloads } from '../../../test/utils/captureDownloads';
import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import ShoppingList from './ShoppingList';

import { server } from '@/test/mocks/server';

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const row = (productName: string, hidden = false) => ({
  productId: productName,
  productName,
  totalAmount: 500,
  unit: 'g',
  isChecked: false,
  hidden,
});

function renderList(items: ReturnType<typeof row>[]) {
  server.use(
    http.get('http://localhost:5050/api/v1/meals/shopping-list', () => HttpResponse.json(items)),
  );
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <HouseholdWrapper>
        <ToastProvider>
          <MemoryRouter>
            <ShoppingList />
          </MemoryRouter>
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
}

describe('ShoppingList in Polish, with a product whose name is hidden', () => {
  const items = [row('Mleko'), row('Private product', true)];

  beforeEach(async () => {
    initI18n([dietPlannerModule]);
    await i18n.changeLanguage('pl');
  });

  afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    await i18n.changeLanguage('en');
  });

  it('shows the Polish name', async () => {
    renderList(items);

    expect(await screen.findByText('Prywatny produkt')).toBeInTheDocument();
    expect(screen.getByText('Mleko')).toBeInTheDocument();
  });

  it('puts the row where its Polish name belongs', async () => {
    renderList([row('Private product', true), row('Proszek do pieczenia'), row('Śmietana')]);
    await screen.findByText('Śmietana');

    expect(screen.getAllByTestId('shopping-list-row').map((r) => r.textContent)).toEqual([
      expect.stringContaining('Proszek do pieczenia'),
      expect.stringContaining('Prywatny produkt'),
      expect.stringContaining('Śmietana'),
    ]);
  });

  it('copies the Polish name', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    renderList(items);
    await screen.findByText('Mleko');

    await user.click(screen.getByTestId('shopping-list-copy'));

    expect(write).toHaveBeenCalledWith('Mleko — 500 g\nPrywatny produkt — 500 g');
  });

  it('exports the Polish name as CSV', async () => {
    const files = captureDownloads();
    renderList(items);
    await screen.findByText('Mleko');

    await userEvent.click(screen.getByTestId('shopping-list-more'));
    await userEvent.click(await screen.findByTestId('shopping-list-export-csv'));

    const [, ...rows] = ((await files[0]?.text()) ?? '').split('\n');
    expect(rows).toEqual(['Mleko,500,g', 'Prywatny produkt,500,g']);
  });
});
