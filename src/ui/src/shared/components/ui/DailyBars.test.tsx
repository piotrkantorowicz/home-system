import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DailyBars, type DailyBar } from './DailyBars';

const bar = (key: string, value: number | null, extra: Partial<DailyBar> = {}): DailyBar => ({
  key,
  label: 'Mon',
  sublabel: '1.10',
  value,
  text: String(value),
  srText: `${key}: ${String(value)}`,
  ...extra,
});

const props = { overLabel: 'over target', missingText: '—', ariaLabel: 'Last 7 days' };

describe('DailyBars', () => {
  it('shows value labels, a ▲ marker for over-target days and a screen-reader list', () => {
    render(
      <DailyBars
        {...props}
        target={2000}
        targetLabel="2 000 target"
        days={[bar('a', 1800), bar('b', 2300, { over: true })]}
      />,
    );
    expect(screen.getByText('▲ 2300')).toBeInTheDocument();
    expect(screen.getByText('2 000 target')).toBeInTheDocument();
    expect(screen.getByTestId('target-line')).toBeInTheDocument();
    expect(screen.getByText('b: 2300 (over target)')).toBeInTheDocument();
  });

  it('renders a missing day differently from a logged zero and omits the line without a target', () => {
    render(<DailyBars {...props} days={[bar('a', 0), bar('b', null, { srText: 'b: none' })]} />);
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('b: none')).toBeInTheDocument();
    expect(screen.queryByTestId('target-line')).toBeNull();
  });

  it('renders a unit apart from the figure so that narrow charts can drop it', () => {
    render(<DailyBars {...props} days={[bar('a', 1800, { unit: 'kcal' })]} />);

    expect(screen.getByText('kcal')).toBeInTheDocument();
    expect(screen.getByText('a: 1800')).toBeInTheDocument();
  });

  it('compact mode hides the figure above each bar', () => {
    render(<DailyBars {...props} compact days={[bar('a', 1800)]} />);
    expect(screen.getByText('1800').className).toContain('hidden');
  });

  it('series tone fills bars from the series tokens, today highlighted and empty days muted', () => {
    const { container } = render(
      <DailyBars
        {...props}
        tone="series"
        days={[bar('a', 100), bar('b', 100, { isToday: true }), bar('c', null)]}
      />,
    );
    const fills = [...container.querySelectorAll<HTMLElement>('.rounded-t-md')].map(
      (el) => el.style.background,
    );
    expect(fills).toEqual([
      'var(--color-series-1)',
      'var(--color-highlight)',
      'var(--color-series-4)',
    ]);
  });

  it('series tone outlines logged bars, today heavier, and keeps the empty stub the smallest', () => {
    const { container } = render(
      <DailyBars
        {...props}
        tone="series"
        days={[bar('a', 0), bar('b', 100, { isToday: true }), bar('c', null)]}
      />,
    );
    const [logged, today, empty] = [...container.querySelectorAll<HTMLElement>('.rounded-t-md')];
    expect(logged).toHaveClass('border', 'border-muted-foreground');
    expect(today).toHaveClass('border-2', 'border-foreground');
    expect(empty?.className).not.toMatch(/\bborder/);
    expect(empty?.style.height).toBe(logged?.style.height);
  });
});
