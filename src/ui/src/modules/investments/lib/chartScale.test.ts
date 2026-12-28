import { describe, expect, it } from 'vitest';

import { fitScale } from './chartScale';

describe('fitScale', () => {
  it.each([
    ['data far from zero', [1_200_000, 1_260_000], [1_200_000, 1_220_000, 1_240_000, 1_260_000]],
    ['flat data', [1200, 1200], [1100, 1150, 1200, 1250, 1300]],
    ['one point', [500], [460, 480, 500, 520, 540]],
    ['data from zero', [0, 900], [0, 250, 500, 750, 1000]],
    ['negative data', [-3000, -1000], [-3000, -2500, -2000, -1500, -1000]],
    ['data around zero', [-400, 600], [-500, -250, 0, 250, 500, 750]],
    ['nothing but zeros', [0, 0], [0, 0.25, 0.5, 0.75, 1]],
  ])('fits %s', (_what, values, ticks) => {
    expect(fitScale(values).ticks).toEqual(ticks);
  });
});
