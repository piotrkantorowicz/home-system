import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Package } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './Button';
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

  it('draws the action as the shared button, with space above it', () => {
    render(
      <MemoryRouter>
        <Button className="mt-4">Shared</Button>
        <EmptyState icon={Package} title="A" action={{ label: 'Link', href: '/products' }} />
        <EmptyState icon={Package} title="B" action={{ label: 'Click', onClick: vi.fn() }} />
      </MemoryRouter>,
    );

    const shared = screen.getByRole('button', { name: 'Shared' }).className;

    expect(screen.getByRole('link', { name: 'Link' }).className).toBe(shared);
    expect(screen.getByRole('button', { name: 'Click' }).className).toBe(shared);
  });
});
