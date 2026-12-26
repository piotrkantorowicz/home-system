import { getModules } from '@shared/lib/module-registry';

import type { DepartureNoticeProps } from '@shared/lib/module-registry';

/** What other modules still hold open for somebody who is about to leave the household. */
export function DepartureNotices(props: DepartureNoticeProps) {
  return getModules().map(({ name, departureNotice: Notice }) =>
    Notice ? <Notice key={name} {...props} /> : null,
  );
}
