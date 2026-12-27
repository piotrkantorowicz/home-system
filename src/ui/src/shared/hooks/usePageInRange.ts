import { useEffect, useEffectEvent, useState } from 'react';

/** The APIs count the rows to skip in 32 bits, so a larger page would be an error, not an empty one. */
const MAX_PAGE = 999_999;

/** The page an address asks for: 1 for anything that is not a whole number above zero. */
export function pageFromAddress(value: string | null): number {
  const page = Number(value ?? 1);
  return Number.isInteger(page) && page > 0 ? Math.min(page, MAX_PAGE) : 1;
}

const pagePath = () => window.location.pathname.replace(/\/$/, '');

interface PageInRange {
  page: number;
  pageSize: number;
  /** Undefined while there is no answer, or once loading failed. */
  data: { items: readonly unknown[]; totalCount: number | string } | undefined;
  isFetching: boolean;
  isPlaceholderData: boolean;
  /** Has to replace the history entry, or Back would return to the page past the end. */
  goToPage: (page: number) => void;
}

/**
 * Sends a page past the end of a list to its last page. True while the answer on screen is not one
 * to show: the list has rows, but none of them belongs here. Show loading then, not an empty list
 * or its pager.
 */
export function usePageInRange({
  page,
  pageSize,
  data,
  isFetching,
  isPlaceholderData,
  goToPage,
}: PageInRange) {
  const total = Number(data?.totalCount ?? 0);
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  // The count of another query, or one about to be replaced, says nothing about where this one ends.
  const current = data !== undefined && !isFetching && !isPlaceholderData;
  const redirect = current && page > lastPage;
  const [mountPath] = useState(pagePath);

  const leave = useEffectEvent(() => {
    // A page that is still loading leaves this one on screen, with the address already changed.
    if (pagePath() === mountPath) goToPage(lastPage);
  });
  useEffect(() => {
    if (redirect) leave();
  }, [redirect, page, lastPage]);

  const noRows = data?.items.length === 0 && total > 0;
  return redirect || (noRows && (isFetching || isPlaceholderData));
}
