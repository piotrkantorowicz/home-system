import { useHousehold } from '@modules/household';

import { useBudgetAccess } from './useBudgetAccess';

import type { SummaryScope } from '../api/queries';

/**
 * The shared/mine choice read from the address (`scope`, `owner`), the same on the overview and the
 * expense list. Only adults have one: a child always sees their own, whatever the address says.
 */
export function useSpendingScope(params: URLSearchParams) {
  const { level } = useBudgetAccess();
  const { members } = useHousehold();
  const adult = level === 'adult';
  const managed = members.filter((m) => m.isManaged);
  const scope: SummaryScope = adult && params.get('scope') !== 'personal' ? 'shared' : 'personal';
  const owner =
    adult && scope === 'personal'
      ? (managed.find((m) => m.personId === params.get('owner'))?.personId ?? null)
      : null;
  return { adult, scope, owner, managed };
}

export type SpendingScope = ReturnType<typeof useSpendingScope>;
