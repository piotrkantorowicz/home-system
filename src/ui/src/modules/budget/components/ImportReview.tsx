import { Banner } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useBudgetQuery } from '../api/queries';
import { useEnvelopeAudience } from '../hooks/useEnvelopeAudience';
import { useEnvelopeLabel } from '../hooks/useEnvelopeLabel';
import { importRows, isSelectable, matchesFilter, selectedTotal } from '../lib/imports';

import { ImportBar } from './ImportBar';
import { ImportIssues } from './ImportIssues';
import { ImportReviewRow } from './ImportReviewRow';
import { ImportToolbar } from './ImportToolbar';

import type { ImportFilter, ImportParties, ReviewRow } from '../lib/imports';
import type { Account, ImportRowInput, StatementPreview } from '../types';

/** Why an import was refused. */
export type ImportFailure = 'conflict' | 'rows' | 'import';

export interface ImportReviewProps {
  preview: StatementPreview;
  /** Counts the previews of this review: each one brings it into view. */
  round: number;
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

// At the top of the screen the bar has the whole height to stick to; under the form it is partly covered.
const bringIntoView = (summary: HTMLParagraphElement | null) => {
  summary?.focus({ preventScroll: true });
  // REASON: jsdom has no scrollIntoView, which the DOM types do not say.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  summary?.closest('section')?.scrollIntoView?.({ block: 'start' });
};

export function ImportReview({
  preview,
  round,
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
  const currency = useBudgetQuery().data?.currency;
  const label = useEnvelopeLabel();
  const audience = useEnvelopeAudience();
  const barRef = useRef<HTMLDivElement>(null);
  const options = envelopes.map((a) => ({ id: a.id, label: label(a), audience: audience(a) }));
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
  // A duplicate is ticked for the person only while they are looking at duplicates.
  const toTick = shownSelectable.filter(
    (r) => active === 'duplicates' || r.candidate.status === 'New',
  );
  const keys = (of: ReviewRow[]) => new Set(of.map((r) => r.candidate.sourceKey));
  // Named apart from the JSX, so that it keeps its identity and a row is not rendered for it.
  const changeRow = (key: string, change: Partial<ReviewRow>) => {
    onChange(new Set([key]), change);
  };

  return (
    <section aria-label={t('import_review')} className="space-y-4">
      <p key={round} ref={bringIntoView} tabIndex={-1} className="text-text-2 text-meta">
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
            canSelect={toTick.some((r) => !r.selected)}
            selected={shownSelected.length}
            onSelectShown={(selected) => {
              onChange(keys(selected ? toTick : shownSelectable), { selected });
            }}
            onCategory={(category) => {
              onChange(keys(shownSelected), { category, categoryChosen: true });
            }}
          />
          {shown.length === 0 ? (
            <p>{t('import_filter_empty')}</p>
          ) : (
            <>
              {/* The bar is last in the page: without this, Tab passes every row on the way to it. */}
              <button
                type="button"
                className="bg-card text-meta sr-only rounded-md font-semibold underline focus:not-sr-only focus:inline-flex focus:min-h-11 focus:items-center focus:px-3"
                onClick={() => {
                  barRef.current?.focus();
                }}
              >
                {t('import_skip_to_bar')}
              </button>
              <ul className="bg-card divide-border @container divide-y rounded-lg border">
                {shown.map((row) => (
                  <ImportReviewRow
                    key={row.candidate.sourceKey}
                    row={row}
                    amount={money(row.candidate.amount)}
                    errors={errors.get(row.candidate.sourceKey)}
                    envelopes={options}
                    defaultId={defaultId}
                    onChange={changeRow}
                  />
                ))}
              </ul>
            </>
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
                {dayShort(s.occurredOn)} · {s.description} ·{' '}
                {money(s.amount, { currency: s.currency })} — {t(`import_skip_reason.${s.reason}`)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {rows.length > 0 && (
        <ImportBar
          ref={barRef}
          currency={currency}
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
