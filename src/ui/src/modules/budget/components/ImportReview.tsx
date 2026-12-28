import { Banner } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { useTranslation } from 'react-i18next';

import { importRows, isSelectable, matchesFilter, selectedTotal } from '../lib/imports';

import { ImportBar } from './ImportBar';
import { ImportIssues } from './ImportIssues';
import { ImportReviewList } from './ImportReviewList';
import { ImportToolbar } from './ImportToolbar';

import type { ImportFilter, ImportParties, ReviewRow } from '../lib/imports';
import type { Account, ImportRowInput, StatementPreview } from '../types';

/** Why an import was refused. */
export type ImportFailure = 'conflict' | 'rows' | 'import';

export interface ImportReviewProps {
  preview: StatementPreview;
  rows: ReviewRow[];
  failure: ImportFailure | null;
  errors: Map<string, string[]>;
  filter: ImportFilter;
  parties: ImportParties;
  envelopes: Account[];
  defaultId: string;
  pending: boolean;
  onFilter: (filter: ImportFilter) => void;
  onChange: (sourceKeys: ReadonlySet<string>, change: Partial<ReviewRow>) => void;
  onImport: (payload: ImportRowInput[]) => void;
  onPreviewAgain: () => void;
}

const focusOnMount = (element: HTMLDivElement | null) => element?.focus();

export function ImportReview({
  preview,
  rows,
  failure,
  errors,
  filter,
  parties,
  envelopes,
  defaultId,
  pending,
  onFilter,
  onChange,
  onImport,
  onPreviewAgain,
}: ImportReviewProps) {
  const { t } = useTranslation('budget');
  const { dayShort, money } = useFormat();
  const payload = importRows(rows, parties, envelopes, defaultId);
  const active = filter === 'errors' && errors.size === 0 ? 'all' : filter;
  const count = (f: ImportFilter) => rows.filter((r) => matchesFilter(r, f, errors)).length;
  const counts = {
    all: rows.length,
    new: count('new'),
    duplicates: count('duplicates'),
    errors: count('errors'),
  };
  const shown = rows.filter((r) => matchesFilter(r, active, errors));
  const shownSelectable = shown.filter((r) => isSelectable(r.candidate));
  const shownSelected = shownSelectable.filter((r) => r.selected);
  const keys = (of: ReviewRow[]) => new Set(of.map((r) => r.candidate.sourceKey));
  // Named apart from the JSX, so that it keeps its identity and a row is not rendered for it.
  const changeRow = (key: string, change: Partial<ReviewRow>) => {
    onChange(new Set([key]), change);
  };

  return (
    <section aria-label={t('import_review')} className="space-y-4">
      <p className="text-text-2 text-meta">
        {t('import_summary', {
          profile: preview.profile,
          from: preview.periodFrom ? dayShort(preview.periodFrom) : '—',
          to: preview.periodTo ? dayShort(preview.periodTo) : '—',
          count: preview.candidates.length,
          selectable: rows.filter((r) => isSelectable(r.candidate)).length,
        })}
      </p>

      {failure && (
        <div ref={focusOnMount} tabIndex={-1}>
          {failure === 'conflict' ? (
            <Banner
              variant="warning"
              onRetry={onPreviewAgain}
              retryLabel={t('import_preview_again')}
            >
              {t('import_conflict')}
            </Banner>
          ) : (
            <Banner variant="error">
              {t(failure === 'rows' ? 'import_rows_rejected' : 'import_error')}
            </Banner>
          )}
        </div>
      )}
      {preview.issues.length > 0 && <ImportIssues issues={preview.issues} />}

      {rows.length === 0 ? (
        <p>{t('import_no_candidates')}</p>
      ) : (
        <>
          <ImportToolbar
            filter={active}
            counts={counts}
            onFilter={onFilter}
            selectable={shownSelectable.length}
            selected={shownSelected.length}
            onSelectShown={(selected) => {
              onChange(keys(shownSelectable), { selected });
            }}
            onCategory={(category) => {
              onChange(keys(shownSelected), { category, categoryChosen: true });
            }}
          />
          {shown.length === 0 ? (
            <p>{t('import_filter_empty')}</p>
          ) : (
            <ImportReviewList
              rows={shown}
              errors={errors}
              envelopes={envelopes}
              defaultId={defaultId}
              onChange={changeRow}
            />
          )}
        </>
      )}

      {preview.skipped.length > 0 && (
        <details>
          <summary className="text-text-2 text-meta cursor-pointer">
            {t('import_skipped', { count: preview.skipped.length })}
          </summary>
          <ul className="text-text-2 text-meta mt-2 space-y-1">
            {preview.skipped.map((s) => (
              <li key={String(s.lineNumber)}>
                {dayShort(s.occurredOn)} · {s.description} · {money(s.amount)} {s.currency} —{' '}
                {t(`import_skip_reason.${s.reason}`)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {rows.length > 0 && (
        <ImportBar
          count={payload.length}
          total={selectedTotal(payload)}
          hidden={payload.length - shownSelected.length}
          disabled={payload.length === 0 || pending}
          onImport={() => {
            onImport(payload);
          }}
        />
      )}
    </section>
  );
}
