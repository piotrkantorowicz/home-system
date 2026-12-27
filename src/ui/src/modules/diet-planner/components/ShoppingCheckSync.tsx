import { useHousehold } from '@modules/household';
import { useOnline } from '@shared/hooks/useOnline';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

import {
  forgetKeptCheck,
  listKeptChecks,
  toCheck,
  type KeptCheck,
} from '../api/hooks/useLocalShoppingChecks';
import {
  applyCheck,
  putShoppingCheck,
  type ShoppingListItemDto,
} from '../api/hooks/useShoppingList';
import { queryKeys } from '../api/queryKeys';
import { mealAccess } from '../utils/householdAccess';

/** The connection is often reported before requests get through. */
const RETRY_DELAYS_MS = [0, 2_000, 5_000, 15_000];

/**
 * Sends the shopping ticks kept on this device: when the app or another page opens, and when the
 * connection returns, on whatever page that happens. Renders nothing.
 */
export function ShoppingCheckSync() {
  const { household, myRole, myPersonId } = useHousehold();
  // Somebody else may have made the ticks on this device: a guest neither sends nor drops them.
  const canTick = mealAccess(myRole, myPersonId ?? undefined, undefined).canPlan;
  const client = useQueryClient();
  const online = useOnline();
  const { pathname } = useLocation();
  const householdId = household?.id;

  useEffect(() => {
    if (!online || !householdId || !canTick) return;
    let stopped = false;
    let timer: number | undefined;

    const send = async (check: KeptCheck) => {
      const { from, to, productId, unit } = check;
      const value = toCheck(check.kept);
      try {
        await putShoppingCheck({ from, to }, { productId, unit, ...value });
      } catch {
        // It stays on the device, marked on its row, for the next attempt.
        return;
      }
      // Into the list first, so that the row does not flip back until the list is loaded again.
      const queryKey = queryKeys.shoppingList.detail({ from, to });
      await client.cancelQueries({ queryKey });
      client.setQueryData<ShoppingListItemDto[]>(queryKey, (items) =>
        items?.map((i) =>
          i.productId === productId && i.unit === unit ? applyCheck(i, value) : i,
        ),
      );
      forgetKeptCheck(check);
      void client.invalidateQueries({ queryKey });
    };

    const attempt = async (index: number) => {
      for (const check of listKeptChecks(householdId)) {
        if (stopped) return;
        await send(check);
      }
      const delay = RETRY_DELAYS_MS[index + 1];
      // `stopped` may have changed while waiting for the answers.
      if (stopped || delay === undefined || listKeptChecks(householdId).length === 0) return;
      timer = window.setTimeout(() => void attempt(index + 1), delay);
    };
    void attempt(0);

    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [online, householdId, canTick, client, pathname]);

  return null;
}
