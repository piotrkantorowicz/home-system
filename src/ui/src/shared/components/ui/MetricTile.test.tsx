import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MetricTile } from './MetricTile';

describe('MetricTile', () => {
  it('renders the primary accent as the highlighted hero tile', () => {
    const { container } = render(<MetricTile label="Net worth" value="12 400" accent="primary" />);

    expect(container.firstChild).toHaveClass('bg-highlight', 'text-highlight-ink');
    expect(screen.getByText('12 400')).toHaveClass('text-highlight-ink');
  });

  it('keeps the default tile neutral', () => {
    const { container } = render(<MetricTile label="Meals" value="3" />);

    expect(container.firstChild).toHaveClass('bg-secondary');
    expect(container.firstChild).not.toHaveClass('bg-highlight');
  });
});
