import { isForbidden, loadErrorKey, loadFailed, type LoadState } from '@shared/api/httpError';
import { Banner } from '@shared/components/ui';
import { focusHeadingWhenGone } from '@shared/lib/focusHeadingWhenGone';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface LoadedQuery extends LoadState {
  error: unknown;
  refetch: () => unknown;
}

export interface LoadErrorProps {
  /** What the section needs. Retry loads only the failed ones again. */
  queries: LoadedQuery[];
  /** Names the section, where a page can show more than one of these. */
  title?: string;
  className?: string;
}

/**
 * Shown in place of data that did not load; nothing while no query has failed. Hide the section's
 * empty state, counts and form with `loadFailed`, which stays true while a retry runs.
 */
export function LoadError({ queries, ...rest }: LoadErrorProps) {
  const failed = queries.filter(loadFailed);
  return failed.length === 0 ? null : <FailedLoad queries={failed} {...rest} />;
}

function FailedLoad({ queries, title, className }: LoadErrorProps) {
  const { t } = useTranslation();
  const failed = queries.filter((query) => query.isError);
  const retryable = failed.filter((query) => !isForbidden(query.error));
  const busy = queries.some((query) => query.isFetching);

  const cause = retryable[0] ?? failed[0];
  const current = cause?.error ? loadErrorKey(cause.error) : null;
  // A retry clears the query's error, and may leave only one that is forbidden: until it ends, the
  // text stays as it was, and the button with it.
  const [last, setLast] = useState(current);
  if (!busy && current !== null && current !== last) setLast(current);
  const message = last ?? current;

  // Opened while a retry was already running: what went wrong is not known here.
  if (message === null) return <p role="status">{t('common.loading')}</p>;

  const retry = t('common.load_error.retry');
  return (
    <Banner
      variant="error"
      {...(title === undefined ? {} : { title, retryName: `${retry}: ${title}` })}
      {...(message !== 'common.load_error.forbidden'
        ? {
            onRetry: () => {
              retryable.forEach((query) => void query.refetch());
            },
          }
        : {})}
      retryLabel={retry}
      retryBusy={busy}
      retryRef={focusHeadingWhenGone}
      {...(className === undefined ? {} : { className })}
    >
      {t(message)}
    </Banner>
  );
}
