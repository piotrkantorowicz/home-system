import { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import i18n from 'i18next';
import { cloneElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { investmentsModule } from '../index';

import { NetWorthChart } from './NetWorthChart';

import type * as Recharts from 'recharts';

// jsdom has no layout, so give the chart a fixed size instead of measuring its container.
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof Recharts>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({
      children,
    }: {
      children: React.ReactElement<{ width?: number; height?: number }>;
    }) => cloneElement(children, { width: 400, height: 200 }),
  };
});

const points = [
  { date: '2026-08-31', total: '1000.00', incomplete: false, invested: null },
  { date: '2026-09-30', total: '1200.00', incomplete: false, invested: '900.00' },
];

beforeEach(() => {
  initI18n([investmentsModule]);
});

describe('NetWorthChart', () => {
  it('draws an invested line next to net worth when there are contributions', () => {
    render(<NetWorthChart points={points} />);

    expect(screen.getByText('Invested')).toBeInTheDocument();
    expect(screen.getByText('Net worth')).toBeInTheDocument();
  });

  it.each([
    ['1200.00', /^1\s200$/, /k$/],
    ['1200000.00', /^1\s200k$/, /000/],
  ])('groups the axis of a total of %s', (total, shown, never) => {
    render(<NetWorthChart points={points.map((p) => ({ ...p, total, invested: null }))} />);

    expect(screen.getByText(shown, { selector: 'tspan' })).toBeInTheDocument();
    expect(screen.queryByText(never, { selector: 'tspan' })).not.toBeInTheDocument();
  });

  it.each([
    ['en', 'The scale does not start at zero.'],
    ['pl', 'Skala nie zaczyna się od zera.'],
  ])('says that the scale does not start at zero (%s)', async (language, note) => {
    await i18n.changeLanguage(language);
    render(<NetWorthChart points={points} />);

    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.queryByText('0', { selector: 'tspan' })).not.toBeInTheDocument();
  });

  it.each([
    ['en', ['85', '87.5', '90', '92.5', '95']],
    ['pl', ['85', '87,5', '90', '92,5', '95']],
  ])('keeps the decimal of a step of 2.5 on the axis (%s)', async (language, labels) => {
    await i18n.changeLanguage(language);
    render(<NetWorthChart points={points.slice(0, 1).map((p) => ({ ...p, total: '90.30' }))} />);

    for (const label of labels) {
      expect(screen.getByText(label, { selector: 'tspan' })).toBeInTheDocument();
    }
  });

  it('says nothing about the scale when it starts at zero', () => {
    render(<NetWorthChart points={points.map((p, i) => ({ ...p, total: String(i * 900) }))} />);

    expect(screen.queryByText(/does not start at zero/)).not.toBeInTheDocument();
  });

  // The chart library draws this by itself, `dot={false}` or not: without it the value would not show.
  it('draws a single point as a dot', () => {
    const { container } = render(<NetWorthChart points={points.slice(0, 1)} />);

    expect(container.querySelector('.recharts-line-dot')).toBeInTheDocument();
  });

  it('draws no invested line without contributions', () => {
    render(<NetWorthChart points={points.map((p) => ({ ...p, invested: null }))} />);

    expect(screen.queryByText('Invested')).not.toBeInTheDocument();
  });
});
