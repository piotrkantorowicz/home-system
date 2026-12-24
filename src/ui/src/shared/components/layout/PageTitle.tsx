import { useTranslation } from 'react-i18next';
import { useMatches } from 'react-router-dom';

import type { PageHandle } from '@shared/lib/module-registry';

function isPageHandle(handle: unknown): handle is PageHandle {
  return (
    typeof handle === 'object' &&
    handle !== null &&
    'titleKey' in handle &&
    typeof handle.titleKey === 'string'
  );
}

/** The browser title of the current page, taken from the deepest route that names one. */
export function PageTitle() {
  const { t } = useTranslation();
  const handle = useMatches()
    .map((match) => match.handle)
    .findLast(isPageHandle);

  // React takes a single string as the content of <title>.
  return <title>{handle ? `${t(handle.titleKey)} · HomeSystem` : 'HomeSystem'}</title>;
}
