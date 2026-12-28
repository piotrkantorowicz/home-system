/**
 * Whether react-hook-form's `dirtyFields` marks anything. For a form with fields that start as `undefined`: an untouched
 * empty input reads as '' or NaN, which makes `isDirty` true. After a change to a field array it also holds `false`s.
 */
export function hasDirtyField(dirty: unknown): boolean {
  if (typeof dirty !== 'object' || dirty === null) return dirty === true;
  return Object.values(dirty).some(hasDirtyField);
}
