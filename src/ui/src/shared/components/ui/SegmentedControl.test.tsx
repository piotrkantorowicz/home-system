import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';

import { Dialog, DialogContent, DialogTitle } from './Dialog';
import { SegmentedControl } from './SegmentedControl';

const options = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
] as const;

function ViewMode() {
  const [value, setValue] = useState<(typeof options)[number]['value']>('week');
  return (
    <>
      <SegmentedControl
        options={[...options]}
        value={value}
        onChange={setValue}
        label="View mode"
      />
      <button
        type="button"
        onClick={() => {
          setValue('day');
        }}
      >
        Reset
      </button>
    </>
  );
}

describe('SegmentedControl', () => {
  it('marks the selected option as checked', () => {
    render(
      <SegmentedControl options={[...options]} value="week" onChange={vi.fn()} label="View mode" />,
    );
    expect(screen.getByRole('radio', { name: 'Week' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Day' })).not.toBeChecked();
  });

  it('calls onChange once when another option is clicked, even before the new value renders', async () => {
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
    expect(onChange).toHaveBeenCalledExactlyOnceWith('month');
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
    expect(onChange).toHaveBeenCalledExactlyOnceWith('month');
  });

  it('wraps to the end of a dialog on Shift+Tab when it comes first', () => {
    render(
      <Dialog open>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Add someone</DialogTitle>
          <ViewMode />
        </DialogContent>
      </Dialog>,
    );
    screen.getByRole('radio', { name: 'Week' }).focus();

    // Only the key press: `userEvent.tab` would move the focus even if the dialog did not.
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Week' }), { key: 'Tab', shiftKey: true });

    expect(screen.getByRole('button', { name: /close/i })).toHaveFocus();
  });

  it.each([
    ['{ArrowRight}', 'Month'],
    ['{ArrowDown}', 'Month'],
    ['{ArrowLeft}', 'Day'],
    ['{ArrowUp}', 'Day'],
    ['{ArrowRight}{ArrowRight}', 'Day'],
  ])('moves selection and focus together between radios on %s', async (keys, name) => {
    render(<ViewMode />);
    await userEvent.tab();
    expect(screen.getByRole('radio', { name: 'Week' })).toHaveFocus();

    await userEvent.keyboard(keys);

    expect(screen.getByRole('radio', { name })).toBeChecked();
    expect(screen.getByRole('radio', { name })).toHaveFocus();
  });

  it('goes back to the selected option after the value changed elsewhere', async () => {
    render(<ViewMode />);
    await userEvent.click(screen.getByRole('radio', { name: 'Month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

    await userEvent.tab({ shift: true });

    expect(screen.getByRole('radio', { name: 'Day' })).toHaveFocus();
    expect(screen.getByRole('radio', { name: 'Day' })).toBeChecked();
  });

  it('keeps the selection when the context menu is opened on another option', async () => {
    render(<ViewMode />);

    await userEvent.pointer({
      keys: '[MouseRight]',
      target: screen.getByRole('radio', { name: 'Month' }),
    });

    expect(screen.getByRole('radio', { name: 'Week' })).toBeChecked();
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

    expect(onChange).toHaveBeenCalledExactlyOnceWith(name.toLowerCase());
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

  it('scrolls again when the selected option gets another label', () => {
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this.textContent === 'A longer month'
          ? new DOMRect(400, 0, 100)
          : new DOMRect(0, 0, 300);
      });
    const control = (month: string) => (
      <SegmentedControl
        options={[
          { value: 'week', label: 'Week' },
          { value: 'month', label: month },
        ]}
        value="month"
        onChange={vi.fn()}
        label="Range"
      />
    );
    const { rerender } = render(control('Month'));
    const group = screen.getByRole('radiogroup', { name: 'Range' });
    expect(group.scrollLeft).toBe(0);

    rerender(control('A longer month'));

    expect(group.scrollLeft).toBe(300);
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
