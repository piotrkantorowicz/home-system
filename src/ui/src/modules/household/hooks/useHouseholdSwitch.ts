import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { invalidateOtherModules } from '../api/queries';

/**
 * Reloads the other modules when a reload finds this person in another household, which they
 * joined on another device. Most query keys hold no household, so an open page would keep the
 * rows of the old one.
 */
export function useHouseholdSwitch(householdId: string | undefined) {
  const client = useQueryClient();
  const previousId = useRef(householdId);

  useEffect(() => {
    const previous = previousId.current;
    previousId.current = householdId;
    // Without a household no module page is open, so there is nothing to reload.
    if (!previous || !householdId || previous === householdId) return;
    void invalidateOtherModules(client);
  }, [client, householdId]);
}
