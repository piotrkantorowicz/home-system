import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { GatedNavLink } from './GatedNavLink';

function renderAt(pathname: string) {
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <GatedNavLink
        href="/budget/expenses"
        end={false}
        activePaths={['/budget/import']}
        className={() => ''}
      >
        Expenses
      </GatedNavLink>
    </MemoryRouter>,
  );
  return screen.getByRole('link', { name: 'Expenses' });
}

describe('GatedNavLink', () => {
  it.each(['/budget/expenses', '/budget/expenses/42', '/budget/import'])(
    'is the current item on %s',
    (pathname) => {
      expect(renderAt(pathname)).toHaveAttribute('aria-current', 'page');
    },
  );

  it('is not the current item on another page', () => {
    expect(renderAt('/budget/envelopes')).not.toHaveAttribute('aria-current');
  });
});
