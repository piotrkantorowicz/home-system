import { pageFromAddress } from '@shared/hooks/usePageInRange';
import { useEffect, useEffectEvent, useReducer, useState } from 'react';
import { NavigationType, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';

const SEARCH_DELAY_MS = 300;

type Values = Record<string, string | number | null>;

interface Field {
  text: string;
  /** The address the text was last compared with. */
  key: string;
  /** A navigation of this hook that has not rendered yet, and the search it carries. */
  inFlight: { search: string } | null;
}

const pagePath = () => window.location.pathname.replace(/\/$/, '');

/**
 * The state of a list page that lives in the address. The search field is the exception: it has its own text, and the
 * address follows it after a pause. The router applies a new address in a transition, so a field that reads its value
 * from the address takes characters back while the user types.
 */
export function useListLocation() {
  const [params, setParams] = useSearchParams();
  const { key } = useLocation();
  const navigationType = useNavigationType();
  const urlSearch = params.get('search') ?? '';
  // A reducer, not useState: a state setter computes the new value early from the last rendered state, which may belong to
  // an address that is still in its transition. The field would then jump back to the previous text.
  const [field, change] = useReducer(
    (current: Field, changes: Partial<Field>): Field => ({ ...current, ...changes }),
    { text: urlSearch, key, inFlight: null },
  );
  const [mountPath] = useState(pagePath);

  // Adjusted during render, so that the field never shows the previous address.
  if (field.key !== key) {
    // Back, Forward and links win over the field. The hook's own write does not: the user may have typed on since.
    // A navigation of the hook is always in flight until it renders, so a link to the same list counts as outside too.
    const fromOutside =
      navigationType === NavigationType.Pop || urlSearch !== field.inFlight?.search;
    change({ key, inFlight: null, ...(fromOutside ? { text: urlSearch } : {}) });
  }

  // Back to the entry on screen drops a navigation that has not rendered and changes no key, so the render above does
  // not see it. Back wins over the field.
  const returnToAddress = useEffectEvent(() => {
    change({ text: urlSearch, inFlight: null });
  });
  useEffect(() => {
    const handlePopState = () => {
      returnToAddress();
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  function write(changes: Values, replace: boolean) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [name, value] of Object.entries(changes)) {
          if (value === null || value === '') next.delete(name);
          else next.set(name, String(value));
        }
        return next;
      },
      { replace },
    );
  }

  function update(values: Values, replace = false) {
    let changes = values;
    if ('search' in values) {
      const text = String(values.search ?? '');
      change({ text, inFlight: { search: text } });
    } else {
      change({ inFlight: { search: field.text } });
      if (field.text !== urlSearch) {
        // A search still waiting goes with this change, into the entry left behind too, so that Back keeps it.
        const search = { search: field.text, page: null };
        write(search, true);
        // A page of the old results means nothing for the new search.
        if (Object.keys(values).join() === 'page') return;
        changes = { ...values, ...search };
      }
    }
    write(changes, replace);
  }

  const writeSearch = useEffectEvent(() => {
    // A page that is still loading leaves this one on screen, with the address already changed.
    if (pagePath() !== mountPath) return;
    update({ search: field.text, page: null }, true);
  });

  const waiting = field.inFlight === null && field.text !== urlSearch;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      writeSearch();
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [waiting, field.text]);

  const rawSize = Number(params.get('pageSize') ?? 25);
  return {
    params,
    search: field.text,
    debouncedSearch: urlSearch,
    update,
    page: pageFromAddress(params.get('page')),
    pageSize: [10, 25, 50, 100].includes(rawSize) ? rawSize : 25,
    setPage: (page: number) => {
      update({ page });
    },
    /** For a page the list corrects itself: it leaves no history entry. */
    replacePage: (page: number) => {
      update({ page: page === 1 ? null : page }, true);
    },
    setPageSize: (pageSize: number) => {
      update({ pageSize, page: null });
    },
    setSearch: (text: string) => {
      change({ text });
    },
  };
}
