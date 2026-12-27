import { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { investmentsModule } from '../index';

import { InvestmentsGate } from './InvestmentsGate';

import { HouseholdWrapper } from '@/test/utils/householdWrapper';

function renderAs(myRole: string) {
  return render(
    <HouseholdWrapper myRole={myRole}>
      <MemoryRouter>
        <Routes>
          <Route element={<InvestmentsGate />}>
            <Route index element={<p>the page</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </HouseholdWrapper>,
  );
}

beforeEach(() => {
  initI18n([investmentsModule]);
});

afterEach(async () => {
  await i18next.changeLanguage('en');
});

it.each(['Owner', 'Adult', 'Child'])('shows the page to %s members', (role) => {
  renderAs(role);
  expect(screen.getByText('the page')).toBeInTheDocument();
});

it.each([
  ['en', 'Investments are not available'],
  ['pl', 'Inwestycje są niedostępne'],
])('keeps a guest out, in %s', async (language, title) => {
  await i18next.changeLanguage(language);
  renderAs('Guest');
  expect(screen.queryByText('the page')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
});

it('guards every page of the module', () => {
  expect(investmentsModule.routes).toHaveLength(1);
  expect(investmentsModule.routes[0]?.Component).toBe(InvestmentsGate);
});
