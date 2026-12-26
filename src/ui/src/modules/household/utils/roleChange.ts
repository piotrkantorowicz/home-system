import type { HouseholdRole } from '../types';

export type RoleChangeQuestion = 'to_owner' | 'from_owner' | 'to_adult' | 'from_adult';

/**
 * What to ask before a role change, or `null` when it applies at once. A change that gives or
 * takes away Owner is asked about, and one between Adult and Child or Guest.
 */
export function roleChangeQuestion(
  from: HouseholdRole,
  to: HouseholdRole,
): RoleChangeQuestion | null {
  if (from === to) return null;
  if (to === 'Owner') return 'to_owner';
  if (from === 'Owner') return 'from_owner';
  if (to === 'Adult') return 'to_adult';
  if (from === 'Adult') return 'from_adult';
  return null;
}

/**
 * The text of the question. An owner who becomes a Child or a Guest also loses the adult rights,
 * and an owner who steps down is addressed directly.
 */
export function roleChangeKey(
  { question, role }: { question: RoleChangeQuestion; role: HouseholdRole },
  isSelf: boolean,
): string {
  if (question !== 'from_owner') return `role_change.${question}`;
  const who = isSelf ? '_self' : '';
  const loses = role === 'Adult' ? '' : '_and_adult';
  return `role_change.from_owner${who}${loses}`;
}
