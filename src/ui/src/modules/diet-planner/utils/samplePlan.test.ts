import { afterEach, describe, expect, it } from 'vitest';

import { samplePlanText } from './samplePlan';

import { pinClock, restoreClock } from '@/test/utils/clock';

const scheduledDates = () =>
  (JSON.parse(samplePlanText(new Date())) as { schedule: { date: string }[] }).schedule.map(
    (day) => day.date,
  );

afterEach(restoreClock);

describe('samplePlanText', () => {
  it.each([
    ['a Sunday', '2026-10-04T12:00:00+02:00', ['2026-10-05', '2026-10-06']],
    ['a month end', '2026-10-31T12:00:00+01:00', ['2026-11-01', '2026-11-02']],
    ['a year end', '2026-12-30T12:00:00+01:00', ['2026-12-31', '2027-01-01']],
    ['a leap February', '2028-02-28T12:00:00+01:00', ['2028-02-29', '2028-03-01']],
    ['the night the clocks go forward', '2027-03-27T23:30:00+01:00', ['2027-03-28', '2027-03-29']],
    // UTC is still on the day before.
    ['just after midnight', '2026-10-07T00:30:00+02:00', ['2026-10-08', '2026-10-09']],
  ])('dates the meals on the two days after %s', (_, instant, expected) => {
    pinClock(instant);

    expect(scheduledDates()).toEqual(expected);
  });

  it('counts from the local day in an evening where UTC is already on the next one', () => {
    pinClock('2026-10-06T20:30:00-04:00', 'America/New_York');

    expect(scheduledDates()).toEqual(['2026-10-07', '2026-10-08']);
  });
});
