import { render, screen } from '@testing-library/react';

import { WeightEntryList } from './WeightEntryList';

import { pinClock, restoreClock } from '@/test/utils/clock';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string) => fallback,
    i18n: { language: 'en' },
  }),
}));

vi.mock('@shared/context/ToastContext', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

describe('WeightEntryList', () => {
  afterEach(restoreClock);

  it('shows the day that was logged in a zone behind UTC', () => {
    pinClock('2026-07-15T12:00:00Z', 'America/New_York');

    render(
      <WeightEntryList
        entries={[{ id: '1', date: '2026-07-15', weightKg: 80, createdAt: '2026-07-15T12:00:00Z' }]}
      />,
      { wrapper: createWrapper() },
    );

    expect(screen.getByText('Jul 15, 2026')).toBeInTheDocument();
  });
});
