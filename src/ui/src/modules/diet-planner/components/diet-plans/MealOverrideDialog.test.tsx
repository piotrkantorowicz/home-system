import { ToastProvider } from '@shared/context/ToastContext';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { createWrapper } from '../../../../test/utils/queryWrapper';

import { MealOverrideDialog } from './MealOverrideDialog';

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

describe('MealOverrideDialog', () => {
  it('offers the supported units instead of free text', async () => {
    const user = userEvent.setup();
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ToastProvider>
          <MealOverrideDialog open onClose={vi.fn()} mealEntryId="m1" />
        </ToastProvider>
      </Wrapper>,
    );

    await user.click(screen.getByRole('button', { name: /add_products.add_button/ }));
    const unit = screen.getByRole('combobox', { name: 'override_dialog.unit' });
    await user.selectOptions(unit, 'piece');

    expect(unit.tagName).toBe('SELECT');
    expect(unit).toHaveValue('piece');
    expect(screen.getAllByRole('option', { name: /product_form\.units\./ })).toHaveLength(11);
  });
});
