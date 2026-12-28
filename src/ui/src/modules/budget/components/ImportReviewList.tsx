import { useFormat } from '@shared/hooks/useFormat';

import { useEnvelopeAudience } from '../hooks/useEnvelopeAudience';
import { useEnvelopeLabel } from '../hooks/useEnvelopeLabel';

import { ImportReviewRow } from './ImportReviewRow';

import type { ReviewRow } from '../lib/imports';
import type { Account } from '../types';

export interface ImportReviewListProps {
  rows: ReviewRow[];
  errors: Map<string, string[]>;
  /** Envelopes a row can go to, and the one it goes to unless changed. */
  envelopes: Account[];
  defaultId: string;
  onChange: (sourceKey: string, change: Partial<ReviewRow>) => void;
}

export function ImportReviewList({
  rows,
  errors,
  envelopes,
  defaultId,
  onChange,
}: ImportReviewListProps) {
  const { money } = useFormat();
  const label = useEnvelopeLabel();
  const audience = useEnvelopeAudience();
  const options = envelopes.map((a) => ({ id: a.id, label: label(a), audience: audience(a) }));

  return (
    <ul className="divide-border divide-y">
      {rows.map((row) => (
        <ImportReviewRow
          key={row.candidate.sourceKey}
          row={row}
          amount={money(row.candidate.amount)}
          errors={errors.get(row.candidate.sourceKey)}
          envelopes={options}
          defaultId={defaultId}
          onChange={onChange}
        />
      ))}
    </ul>
  );
}
