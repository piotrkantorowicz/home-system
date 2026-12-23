import { z } from 'zod';

/** A number input that may be left empty: `''` becomes `null`, not `Number('') === 0`. */
export const optionalNumber = (min: number, max: number) =>
  z
    .preprocess(
      (value) => (value === '' ? null : value),
      z.coerce.number().min(min).max(max).nullable(),
    )
    .optional();
