import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StatusPill } from './StatusPill';

describe('StatusPill', () => {
  it.each([
    ['good', 'bg-good-soft', 'text-good'],
    ['over', 'bg-over-soft', 'text-over'],
    ['neutral', 'bg-secondary', 'text-muted-foreground'],
  ] as const)('uses the %s status tokens', (variant, bg, fg) => {
    render(<StatusPill variant={variant}>Label</StatusPill>);

    expect(screen.getByText('Label')).toHaveClass(bg, fg);
  });
});
