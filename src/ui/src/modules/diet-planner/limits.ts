/** Input limits; mirrors `DietPlanner.Domain/InputLimits.cs`, which the server enforces. */
export const INPUT_LIMITS = {
  nameLength: 200,
  slotNameLength: 100,
  waterNoteLength: 500,
  minWeightKg: 1,
  maxWeightKg: 600,
  maxCaloriesPer100g: 900,
  maxWaterAmountMl: 5000,
} as const;
