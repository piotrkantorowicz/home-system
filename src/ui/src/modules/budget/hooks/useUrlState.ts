import { useSearchParams } from 'react-router-dom';

import { currentMonth, isMonth } from '../lib/dates';

/**
 * Page state kept in the address, so Back and reload restore it. The history entry is replaced,
 * a `null` value drops the param (the default), and anything unreadable falls back to the default.
 */
export function useUrlState() {
  const [params, setParams] = useSearchParams();
  // One call per event: two updates in the same tick would both start from the same params.
  const set = (values: Record<string, string | null>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(values)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      // The search box is controlled by the address: applied later, the caret jumps to the end.
      { replace: true, flushSync: 'search' in values },
    );
  };
  const raw = params.get('month') ?? '';
  const month = isMonth(raw) ? raw : currentMonth();
  /** The param value for a month: the current one stays out of the address. */
  const monthParam = (value: string) => (value === currentMonth() ? null : value);
  return { params, set, month, monthParam };
}
