import { iso } from './weekHistory';

const catalogue = {
  products: [
    {
      name: 'Chicken Breast',
      caloriesPer100g: 165,
      proteinPer100g: 31,
      carbsPer100g: 0,
      fatPer100g: 3.6,
      fiberPer100g: 0,
      unit: 'g',
    },
    {
      name: 'Brown Rice',
      caloriesPer100g: 362,
      proteinPer100g: 7.5,
      carbsPer100g: 76,
      fatPer100g: 2.7,
      fiberPer100g: 3.5,
      unit: 'g',
    },
  ],
  recipes: [
    {
      name: 'Grilled Chicken with Rice',
      description: 'Simple and healthy',
      servings: 2,
      prepTimeMinutes: 30,
      ingredients: [
        { product: 'Chicken Breast', amount: 300, unit: 'g' },
        { product: 'Brown Rice', amount: 150, unit: 'g' },
      ],
      instructions: '1. Grill chicken. 2. Cook rice.',
    },
  ],
};

/** The sample import as JSON, with its meals on the two local days after `today`. */
export function samplePlanText(today: Date): string {
  // Built from date parts, so that month ends and clock changes do not shift the day.
  const dayAfter = (days: number) =>
    iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days));
  const schedule = [
    {
      date: dayAfter(1),
      meals: [{ type: 'lunch', recipe: 'Grilled Chicken with Rice', servings: 1 }],
    },
    {
      date: dayAfter(2),
      meals: [{ type: 'dinner', recipe: 'Grilled Chicken with Rice', servings: 1 }],
    },
  ];
  return JSON.stringify({ ...catalogue, schedule }, null, 2);
}

export function samplePlanUrl(text: string): string {
  return `data:application/json;charset=utf-8,${encodeURIComponent(text)}`;
}
