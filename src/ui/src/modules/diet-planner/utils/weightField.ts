import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { weightInKg, weightInUnit } from '@shared/lib/format';

import type { Preferences } from '@shared/hooks/usePreferences';

const round = (value: number, decimals: number) => Number(value.toFixed(decimals));

/** How a body weight is typed in the chosen unit. The API always counts in kilograms. */
export function weightField(unit: Preferences['weightUnit']) {
  const toField = (kg: number) => round(weightInUnit(kg, unit), 1);
  return {
    unit,
    // Rounded inwards: what the form accepts must not turn into more or less than the server takes.
    range: {
      min: Math.ceil(weightInUnit(INPUT_LIMITS.minWeightKg, unit) * 10) / 10,
      max: Math.floor(weightInUnit(INPUT_LIMITS.maxWeightKg, unit) * 10) / 10,
    },
    toField,
    /**
     * Two decimals, as the server stores. `saved` is the weight the field was filled with: when the
     * field still shows it, it is kept as it is, so saving the form never shifts it by rounding.
     */
    toKg: (value: number, saved?: number | null) =>
      saved !== null && saved !== undefined && toField(saved) === value
        ? saved
        : round(weightInKg(value, unit), 2),
  };
}
