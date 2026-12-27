import type { PendingAction } from './conversation';

export type Names = NonNullable<PendingAction['names']>;

/** The name behind an id, as the server sent it with the held action. */
export function nameOf(names: Names, id: string, fallback: string): string {
  const name = Object.hasOwn(names, id) ? names[id] : undefined;
  return typeof name === 'string' ? name : fallback;
}
