import { lastDates } from '@modules/diet-planner/utils/waterHistory';
import { iso } from '@modules/diet-planner/utils/weekHistory';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { WeekReviewCard } from './WeekReviewCard';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const today = iso(new Date());

function renderCard(url = '/') {
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <MemoryRouter initialEntries={[url]}>
        <WeekReviewCard week={[]} target={2000} today={today} />
      </MemoryRouter>
    </Wrapper>,
  );
}

describe('WeekReviewCard', () => {
  it('switches to 30 days of meals and recomputes the figures for them', async () => {
    const [from] = lastDates(today, 30);
    const [older] = lastDates(today, 20);
    let requested: URLSearchParams | undefined;
    const meal = { status: 'Done', carbs: 0, fat: 0, fiber: 0 };
    server.use(
      http.get('http://localhost:5050/api/v1/meals', ({ request }) => {
        requested = new URL(request.url).searchParams;
        return HttpResponse.json([
          { ...meal, date: older, calories: 2500, protein: 40 },
          { ...meal, date: today, calories: 500, protein: 30 },
        ]);
      }),
    );
    renderCard();
    expect(screen.getByText('dashboard.week_empty')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'dashboard.range_month' }));

    const chart = await screen.findByRole('figure', { name: 'dashboard.month_review_title' });
    expect(within(chart).getAllByRole('listitem')).toHaveLength(30);
    expect([requested?.get('From'), requested?.get('To')]).toEqual([from, today]);
    const tile = (label: string) => screen.getByText(label).parentElement;
    expect(tile('dashboard.week_avg_full_days')).toHaveTextContent(/2\s?500/);
    expect(tile('dashboard.week_over_days')).toHaveTextContent(/1$/);
    expect(tile('dashboard.week_avg_protein')).toHaveTextContent('40');
  });

  it('opens on the month when the URL says so', () => {
    renderCard('/?range=month');
    expect(screen.getByRole('radio', { name: 'dashboard.range_month' })).toBeChecked();
  });
});
