import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { ML_PER_FL_OZ } from '@shared/lib/format';

import type { Preferences } from '@shared/hooks/usePreferences';

type VolumeUnit = Preferences['volumeUnit'];

interface UnitField {
  mlPerUnit: number;
  decimals: number;
  /** What one press of plus or minus changes, in ml. */
  stepMl: number;
  /** The `step` of the number field: millilitres are whole. */
  inputStep: number | 'any';
}

const FIELDS: Record<VolumeUnit, UnitField> = {
  ml: { mlPerUnit: 1, decimals: 0, stepMl: 50, inputStep: 1 },
  L: { mlPerUnit: 1000, decimals: 3, stepMl: 50, inputStep: 'any' },
  oz: { mlPerUnit: ML_PER_FL_OZ, decimals: 1, stepMl: ML_PER_FL_OZ, inputStep: 'any' },
};

/** How an amount is typed in the chosen unit. The app itself always counts in whole millilitres. */
export function waterField(unit: VolumeUnit) {
  const { mlPerUnit, decimals, stepMl, inputStep } = FIELDS[unit];
  const scale = 10 ** decimals;
  const maxMl = INPUT_LIMITS.maxWaterAmountMl;
  const min = 1 / scale;
  // Rounded down: the largest amount offered must not turn into more than the server takes.
  const max = Math.floor((maxMl / mlPerUnit) * scale) / scale;
  const inUnit = (ml: number) =>
    Math.max(min, Math.min(max, Number((ml / mlPerUnit).toFixed(decimals))));
  return {
    inputStep,
    min,
    max,
    /** The amount in the unit, rounded to what the field takes and never outside its limits. */
    inUnit,
    /** For the value of the number input, which is always written with a point. */
    toText: (ml: number) => String(inUnit(ml)),
    toMl: (text: string) => Math.round(Number(text) * mlPerUnit),
    /**
     * One press of plus or minus. Minus stops at one step, and never raises a smaller amount.
     * From an empty field both give one step.
     */
    step: (ml: number, direction: 1 | -1) => {
      if (ml < 1) return Math.round(stepMl);
      const lowest = Math.max(1, Math.min(ml, stepMl));
      return Math.round(Math.min(maxMl, Math.max(lowest, ml + direction * stepMl)));
    },
    isValid: (ml: number) => ml >= 1 && ml <= maxMl,
  };
}
