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
  it('switches to 30 days of meals', async () => {
    server.use(
      http.get('http://localhost:5050/api/v1/meals', () =>
        HttpResponse.json([
          {
            date: today,
            status: 'Done',
            calories: 500,
            protein: 30,
            carbs: 0,
            fat: 0,
            fiber: 0,
          },
        ]),
      ),
    );
    renderCard();
    expect(screen.getByText('dashboard.week_empty')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'dashboard.range_month' }));

    const chart = await screen.findByRole('figure', { name: 'dashboard.month_review_title' });
    expect(within(chart).getAllByRole('listitem')).toHaveLength(30);
  });

  it('opens on the month when the URL says so', () => {
    renderCard('/?range=month');
    expect(screen.getByRole('radio', { name: 'dashboard.range_month' })).toBeChecked();
  });
});
