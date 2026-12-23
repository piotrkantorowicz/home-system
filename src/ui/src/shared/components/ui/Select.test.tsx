import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Select } from './Select';

describe('Select', () => {
  it('lets className set the width, with no wrapper or second arrow around it', () => {
    const { container } = render(
      <Select aria-label="Category" className="w-auto">
        <option>Food</option>
      </Select>,
    );
    const select = screen.getByRole('combobox', { name: 'Category' });
    expect(container.firstElementChild).toBe(select);
    expect(container.querySelector('svg')).toBeNull();
    expect(select).toHaveClass('w-auto');
    expect(select).not.toHaveClass('w-full');
  });
});
