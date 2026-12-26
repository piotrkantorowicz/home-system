/** Input limits; mirrors `DietPlanner.Domain/InputLimits.cs`, which the server enforces. */
export const INPUT_LIMITS = {
  nameLength: 200,
  slotNameLength: 100,
  waterNoteLength: 500,
  minWeightKg: 1,
  maxWeightKg: 600,
  maxCaloriesPer100g: 900,
  maxMacroGramsPer100g: 100,
  maxDensityGramsPerMl: 10,
  maxGramPerPiece: 100_000,
  maxAmount: 100_000,
  maxRecipeServings: 1_000,
  maxMealServings: 50,
  maxWaterAmountMl: 5000,
} as const;
