import { render, screen } from '@testing-library/react';

import { WeightProgressCard } from './WeightProgressCard';

import type { WeightEntryDto } from '@modules/diet-planner/api/hooks/useWeightEntries';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string) => fallback,
    i18n: { language: 'en' },
  }),
}));

const entries: WeightEntryDto[] = [
  { id: '1', date: '2024-01-01', weightKg: 90, createdAt: '2024-01-01T00:00:00Z' },
  { id: '2', date: '2024-02-01', weightKg: 85, createdAt: '2024-02-01T00:00:00Z' },
];

describe('WeightProgressCard', () => {
  it('returns null when target weight is missing', () => {
    const { container } = render(<WeightProgressCard entries={entries} targetWeightKg={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('returns null when no entries', () => {
    const { container } = render(<WeightProgressCard entries={[]} targetWeightKg={80} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders current weight, kg remaining, and progress', () => {
    render(<WeightProgressCard entries={entries} targetWeightKg={80} />);

    expect(screen.getByText('85.0 kg')).toBeInTheDocument();
    expect(screen.getByText('To target').parentElement).toHaveTextContent(/^To target5\.0 kg/);
    expect(screen.getByText(/50%/)).toBeInTheDocument();
    expect(screen.getByTestId('progress-fill')).toHaveStyle({ width: '50%' });
  });

  it.each([
    ['the last entry by the plan start', '2024-01-15', '50%'],
    ['the first entry after an earlier plan start', '2023-12-01', '50%'],
    ['the entry of the plan start day', '2024-02-01', '0%'],
  ])('counts progress from %s', (_case, planStartDate, percent) => {
    render(
      <WeightProgressCard entries={entries} targetWeightKg={80} planStartDate={planStartDate} />,
    );

    expect(screen.getByTestId('progress-fill')).toHaveStyle({ width: percent });
  });

  it.each([
    ['losing towards a lower target', 90, 85, 80, 'losing', 'text-good'],
    ['losing away from a higher target', 90, 85, 95, 'losing', 'text-over'],
    ['gaining towards a higher target', 85, 90, 95, 'gaining', 'text-good'],
    ['gaining away from a lower target', 85, 90, 80, 'gaining', 'text-over'],
    ['gaining far past a higher target', 70, 90, 75, 'gaining', 'text-over'],
  ])('colours %s', (_case, start, current, target, direction, colour) => {
    const history = entries.map((e, i) => ({ ...e, weightKg: i === 0 ? start : current }));
    render(<WeightProgressCard entries={history} targetWeightKg={target} />);

    expect(screen.getByText(direction)).toHaveClass(colour);
  });
});
