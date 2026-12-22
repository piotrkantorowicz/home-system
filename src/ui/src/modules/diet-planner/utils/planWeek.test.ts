import { afterEach, describe, expect, it, vi } from 'vitest';

import { planWeek } from './planWeek';

describe('planWeek', () => {
  it('counts whole weeks from the start date', () => {
    expect(planWeek('2026-12-01', '2026-12-01')).toBe(1);
    expect(planWeek('2026-12-01', '2026-12-07')).toBe(1);
    expect(planWeek('2026-12-01', '2026-12-08')).toBe(2);
  });

  it('crosses a year boundary', () => {
    expect(planWeek('2025-12-29', '2026-01-05')).toBe(2);
    expect(planWeek('2026-01-01', '2026-12-31')).toBe(53);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is unaffected by DST changes', () => {
    // A zone with DST: under UTC this would pass even for a local-midnight implementation.
    vi.stubEnv('TZ', 'Europe/Warsaw');
    expect(planWeek('2026-03-28', '2026-04-04')).toBe(2);
    expect(planWeek('2026-10-24', '2026-10-31')).toBe(2);
  });

  it('is null before the start', () => {
    expect(planWeek('2026-12-10', '2026-12-09')).toBeNull();
  });
});
