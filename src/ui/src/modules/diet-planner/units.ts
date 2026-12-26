/** The canonical units the API accepts. Mirrors `UnitConverter.GetSupportedUnits()` in the backend. */
export const UNITS = [
  'g',
  'kg',
  'oz',
  'lb',
  'ml',
  'l',
  'cup',
  'tbsp',
  'tsp',
  'fl oz',
  'piece',
] as const;

/** The highest amount per unit: 100 kg, or 1000 pieces. Mirrors `UnitConverter.MaxAmount` in the backend. */
const MAX_AMOUNT: Record<(typeof UNITS)[number], number> = {
  g: 100_000,
  kg: 100,
  oz: 3_527,
  lb: 220,
  ml: 100_000,
  l: 100,
  cup: 422,
  tbsp: 6_762,
  tsp: 20_288,
  'fl oz': 3_381,
  piece: 1_000,
};

/** An older unit that is not in the list is left to the server. */
export const maxAmount = (unit: string) =>
  (MAX_AMOUNT as Record<string, number | undefined>)[unit] ?? MAX_AMOUNT.g;
