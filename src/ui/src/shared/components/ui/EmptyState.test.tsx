import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Package } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { EmptyState } from './EmptyState';

describe('EmptyState', () => {
  it('links to the page the action names', () => {
    render(
      <MemoryRouter>
        <EmptyState
          icon={Package}
          title="Product not found"
          action={{ label: 'Back to Products', href: '/products' }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Product not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Products' })).toHaveAttribute(
      'href',
      '/products',
    );
  });

  it('runs the action when its button is clicked', async () => {
    const onClick = vi.fn();
    render(
      <EmptyState icon={Package} title="Nothing found" action={{ label: 'Clear', onClick }} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));

    expect(onClick).toHaveBeenCalledOnce();
  });
});
