import { Banner } from '@shared/components/ui';
import { useTranslation } from 'react-i18next';

import { lineRanges } from '../lib/imports';

import type { StatementPreview } from '../types';

const REASONS = ['MissingColumn', 'InvalidDate', 'InvalidAmount', 'ExcessPrecision'] as const;

/** A longer group folds its line numbers away. */
const MAX_LINES_SHOWN = 10;

export interface ImportIssuesProps {
  issues: StatementPreview['issues'];
}

/** The lines of the file that could not be read, grouped by why. */
export function ImportIssues({ issues }: ImportIssuesProps) {
  const { t } = useTranslation('budget');
  const groups = Map.groupBy(issues, (i) => REASONS.find((r) => r === i.code) ?? 'other');

  return (
    <Banner variant="warning">
      <p>{t('import_issues', { count: issues.length })}</p>
      <ul className="mt-1 space-y-1 wrap-anywhere">
        {[...groups].map(([code, group]) => {
          const reason = t(`import_issue_reason.${code}`);
          const lines = lineRanges(group.map((i) => Number(i.lineNumber)));
          return (
            <li key={code}>
              {group.length > MAX_LINES_SHOWN ? (
                <details>
                  <summary className="focus-visible:ring-ring cursor-pointer rounded-sm focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11">
                    {t('import_issue_many', { reason, count: group.length })}
                  </summary>
                  <p>{lines}</p>
                </details>
              ) : (
                t('import_issue_lines', { reason, lines, count: group.length })
              )}
            </li>
          );
        })}
      </ul>
    </Banner>
  );
}
