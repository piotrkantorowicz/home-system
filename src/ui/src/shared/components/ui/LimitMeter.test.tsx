import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LimitMeter } from './LimitMeter';

describe('LimitMeter', () => {
  it('grows the fill on mount only when motion is allowed', () => {
    const { container } = render(<LimitMeter percent={40} />);
    const fill = container.querySelector('[aria-hidden] > div');

    expect(fill).toHaveClass('motion-safe:animate-bar-fill');
    expect(fill).not.toHaveClass('animate-bar-fill');
    expect(fill).toHaveStyle({ width: '40%' });
  });

  it('switches the fill to the over colour past the limit', () => {
    const { container } = render(<LimitMeter percent={100} over limitAt={80} />);

    expect(container.querySelector('[aria-hidden] > div')).toHaveClass('bg-over');
  });

  it('switches the fill to the warning colour near the limit', () => {
    const { container } = render(<LimitMeter percent={85} near />);

    expect(container.querySelector('[aria-hidden] > div')).toHaveClass('bg-warning');
  });
});
