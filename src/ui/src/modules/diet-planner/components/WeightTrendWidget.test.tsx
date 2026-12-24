import { render } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';

import { WeightTrendWidget } from './WeightTrendWidget';

import { server } from '@/test/mocks/server';
import { pinClock, restoreClock } from '@/test/utils/clock';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('WeightTrendWidget range', () => {
  afterEach(restoreClock);

  it.each([
    ['2026-07-15T00:30:00+02:00', '2026-06-15..2026-07-15'],
    ['2026-04-10T01:30:00+02:00', '2026-03-11..2026-04-10'],
    ['2026-11-10T01:30:00+01:00', '2026-10-11..2026-11-10'],
  ])('asks for the last 30 local days up to today at %s', async (now, expected) => {
    pinClock(now);
    const ranges: string[] = [];
    server.use(
      http.get('http://localhost:5050/api/v1/weight-entries', ({ request }) => {
        const params = new URL(request.url).searchParams;
        ranges.push(`${params.get('from') ?? ''}..${params.get('to') ?? ''}`);
        return HttpResponse.json([]);
      }),
    );

    render(
      <MemoryRouter>
        <WeightTrendWidget />
      </MemoryRouter>,
      { wrapper: createWrapper() },
    );

    await vi.waitFor(() => {
      expect(ranges).toContain(expected);
    });
  });
});
