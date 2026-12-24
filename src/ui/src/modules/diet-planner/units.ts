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
