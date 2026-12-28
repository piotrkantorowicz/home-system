import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { investmentsModule } from '../index';

import { RecordBalanceForm } from './RecordBalanceForm';
import { RecordContributionForm } from './RecordContributionForm';

import type { Wallet } from '../types';

import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('@modules/household', () => ({ useHousehold: () => ({ myPersonId: 'me' }) }));
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'alex' } } }),
}));

const wallet: Wallet = {
  id: 'w1',
  name: 'XTB IKE',
  institution: 'XTB',
  kind: 'IKE',
  currency: 'PLN',
  visibility: 'Shared',
  ownerPersonId: 'me',
  ownerName: 'Alex',
  isArchived: false,
  version: 1,
  createdAt: '2026-01-01T10:00:00Z',
  canChangeVisibility: true,
  canDelete: false,
  latestBalance: null,
  latestAsOf: null,
  latestBalancePln: null,
  previousBalance: null,
  changeSincePrevious: null,
  rate: null,
  rateMissing: false,
};

const FORMS = [
  { form: 'balance', Form: RecordBalanceForm, field: /^(Balance|Saldo) \(PLN\)$/ },
  { form: 'contribution', Form: RecordContributionForm, field: /^(Amount|Kwota) \(PLN\)$/ },
];
const MESSAGES = [
  { lang: 'en', text: '1.234', message: /Not clear which amount this is/ },
  { lang: 'en', text: '10000000000', message: /The amount is too large/ },
  { lang: 'en', text: '100 EUR', message: /This amount is in another currency. Enter it in PLN/ },
  { lang: 'pl', text: '100 EUR', message: /Ta kwota jest w innej walucie. Podaj ją w PLN/ },
  { lang: 'pl', text: '1.234', message: /Nie wiadomo, o jaką kwotę chodzi/ },
  { lang: 'pl', text: '10000000000', message: /Kwota jest za duża/ },
];

beforeAll(() => {
  initI18n([investmentsModule]);
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe.each(FORMS)('the $form amount', ({ Form, field }) => {
  it.each(MESSAGES)('says in $lang what is wrong with $text', async ({ lang, text, message }) => {
    await i18n.changeLanguage(lang);
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ToastProvider>
          <Form wallet={wallet} />
        </ToastProvider>
      </Wrapper>,
    );

    await userEvent.type(screen.getByLabelText(field), text);
    await userEvent.click(screen.getByRole('button', { name: /^(Save|Zapisz)/ }));

    expect(screen.getByText(message)).toBeInTheDocument();
  });
});
