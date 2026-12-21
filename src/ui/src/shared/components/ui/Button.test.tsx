import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';

import { Button } from './Button';

describe('Button', () => {
  it('exposes its native button through ref', () => {
    const ref = createRef<HTMLButtonElement>();

    render(<Button ref={ref}>Save</Button>);

    expect(ref.current).toBe(screen.getByRole('button', { name: 'Save' }));
  });

  it('composes its ref onto the child when using asChild', () => {
    const ref = createRef<HTMLButtonElement>();
    const childRef = createRef<HTMLButtonElement>();

    render(
      <Button asChild ref={ref}>
        <button type="button" ref={childRef}>
          Settings
        </button>
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Settings' });
    expect(ref.current).toBe(button);
    expect(childRef.current).toBe(button);
  });

  it('keeps a 44px touch target on phones for compact sizes', () => {
    render(<Button size="xs">Row</Button>);

    expect(screen.getByRole('button', { name: 'Row' })).toHaveClass('max-md:h-11');
  });

  it('fills the default action with the highlight', () => {
    render(<Button>Save</Button>);

    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass(
      'bg-highlight',
      'text-highlight-ink',
    );
  });

  it('marks a pressed filter chip with the highlight', () => {
    render(
      <Button variant="outline" size="chip" aria-pressed="true">
        Unpaid
      </Button>,
    );

    expect(screen.getByRole('button', { name: 'Unpaid' })).toHaveClass('aria-pressed:bg-highlight');
  });
});
