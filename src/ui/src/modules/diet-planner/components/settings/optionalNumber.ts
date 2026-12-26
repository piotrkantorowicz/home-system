import { z } from 'zod';

const numberInRange = (min: number, max: number) => {
  const error = 'form_errors.number_range';
  return z.coerce.number({ error }).min(min, error).max(max, error);
};

/** A number input that may be left empty: `''` becomes `null`, not `Number('') === 0`. */
export const optionalNumber = ({ min, max }: { min: number; max: number }) =>
  z
    .preprocess((value) => (value === '' ? null : value), numberInRange(min, max).nullable())
    .optional();

/** A number input that must be filled in: `''` is reported as missing, not as `0`. */
export const requiredNumber = (
  { min, max }: { min: number; max: number },
  rangeError = 'form_errors.number_range',
) =>
  z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.coerce.number({ error: 'form_errors.required' }).min(min, rangeError).max(max, rangeError),
  );
