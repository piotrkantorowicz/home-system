import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';

import { SegmentedControl } from './SegmentedControl';

const options = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
] as const;

describe('SegmentedControl', () => {
  it('marks the selected option as checked', () => {
    render(
      <SegmentedControl options={[...options]} value="week" onChange={vi.fn()} label="View mode" />,
    );
    expect(screen.getByRole('radio', { name: 'Week' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Day' })).not.toBeChecked();
  });

  it('calls onChange when another option is clicked', async () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={[...options]}
        value="week"
        onChange={onChange}
        label="View mode"
      />,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Month' }));
    expect(onChange).toHaveBeenCalledWith('month');
  });

  it('moves selection with the arrow keys', async () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={[...options]}
        value="week"
        onChange={onChange}
        label="View mode"
      />,
    );
    screen.getByRole('radio', { name: 'Week' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenCalledWith('month');
  });

  it('renders tabs that point at their panel when asked to', () => {
    render(
      <SegmentedControl
        options={[...options]}
        value="week"
        onChange={vi.fn()}
        label="Range"
        tabsId="range"
      />,
    );

    const selected = screen.getByRole('tab', { name: 'Week' });
    expect(screen.getByRole('tablist', { name: 'Range' })).toBeInTheDocument();
    expect(selected).toHaveAttribute('aria-selected', 'true');
    expect(selected).toHaveAttribute('id', 'range-tab-week');
    expect(selected).toHaveAttribute('aria-controls', 'range-panel-week');
    expect(screen.getByRole('tab', { name: 'Day' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Day' })).not.toHaveAttribute('aria-controls');
  });

  it.each([
    ['{ArrowRight}', 'Month'],
    ['{ArrowLeft}', 'Day'],
    ['{Home}', 'Day'],
    ['{End}', 'Month'],
  ])('moves selection and focus between tabs on %s', async (key, name) => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={[...options]}
        value="week"
        onChange={onChange}
        label="Range"
        tabsId="range"
      />,
    );
    screen.getByRole('tab', { name: 'Week' }).focus();

    await userEvent.keyboard(key);

    expect(onChange).toHaveBeenCalledWith(name.toLowerCase());
    expect(screen.getByRole('tab', { name })).toHaveFocus();
  });

  it.each(['{Alt>}{ArrowLeft}{/Alt}', '{Meta>}{ArrowLeft}{/Meta}', '{Control>}{End}{/Control}'])(
    'leaves %s to the browser',
    async (keys) => {
      const onChange = vi.fn();
      render(
        <SegmentedControl
          options={[...options]}
          value="week"
          onChange={onChange}
          label="Range"
          tabsId="range"
        />,
      );
      screen.getByRole('tab', { name: 'Week' }).focus();

      await userEvent.keyboard(keys);

      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByRole('tab', { name: 'Week' })).toHaveFocus();
    },
  );

  it('scrolls the selected option into the middle when the row is too narrow', () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this.textContent === 'Month' ? new DOMRect(400, 0, 100) : new DOMRect(0, 0, 300);
      });
    render(
      <SegmentedControl options={[...options]} value="month" onChange={vi.fn()} label="Range" />,
    );

    expect(screen.getByRole('radiogroup', { name: 'Range' }).scrollLeft).toBe(300);
    rect.mockRestore();
  });

  it('puts the highlight on the selected option only', () => {
    render(
      <SegmentedControl options={[...options]} value="week" onChange={vi.fn()} label="Range" />,
    );

    expect(screen.getByRole('radio', { name: 'Week' })).toHaveClass('bg-highlight');
    expect(screen.getByRole('radio', { name: 'Day' })).not.toHaveClass('bg-highlight');
  });
});
