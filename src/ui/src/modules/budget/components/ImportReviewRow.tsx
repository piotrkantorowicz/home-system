import { Checkbox, Input, Num, Select, StatusPill } from '@shared/components/ui';
import { formatDayShort } from '@shared/lib/format';
import { memo, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { isSelectable } from '../lib/imports';
import { EXPENSE_CATEGORIES } from '../types';

import type { ReviewRow } from '../lib/imports';
import type { ExpenseCategory } from '../types';

const MAX_DESCRIPTION = 80;

const statusVariant = {
  New: 'good',
  PossibleDuplicate: 'over',
  AlreadyImported: 'neutral',
  VoidedEarlier: 'neutral',
} as const;

export interface EnvelopeOption {
  id: string;
  label: string;
  audience: string;
}

export interface ImportReviewRowProps {
  row: ReviewRow;
  /** As written. The dates are written here instead, so that only a changed row formats them. */
  amount: string;
  errors: string[] | undefined;
  envelopes: EnvelopeOption[];
  defaultId: string;
  onChange: (sourceKey: string, change: Partial<ReviewRow>) => void;
}

function Row({ row, amount, errors, envelopes, defaultId, onChange }: ImportReviewRowProps) {
  const { t, i18n } = useTranslation('budget');
  const tickId = useId();
  const { candidate } = row;
  const key = candidate.sourceKey;
  const selectable = isSelectable(candidate);
  const status = candidate.status as keyof typeof statusVariant;
  const envelope = envelopes.find((e) => e.id === (row.accountId ?? defaultId));
  const day = (value: string) => formatDayShort(value, i18n.language);
  const match = candidate.status === 'PossibleDuplicate' ? candidate.matches[0] : undefined;
  const more = candidate.matches.length - 1;
  const looksLike = match && {
    description: match.description ?? t(`categories.${match.category}`),
    day: day(match.occurredOn),
  };

  return (
    <li className="py-1.5" aria-label={candidate.description}>
      <div className="flex items-start gap-1">
        {/* The box itself is small: its label is the 44 px tap area on a phone. */}
        <label
          htmlFor={tickId}
          className="grid size-11 flex-none place-items-center md:h-10.5 md:w-8"
        >
          <Checkbox
            id={tickId}
            aria-label={t('import_include_row', { description: candidate.description })}
            checked={row.selected}
            disabled={!selectable}
            onChange={(event) => {
              onChange(key, { selected: event.target.checked });
            }}
          />
        </label>
        {/* A phone: description, then date and amount, then the two lists side by side. */}
        <div className="grid min-w-0 flex-1 grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] items-center gap-x-2 gap-y-1 md:flex md:flex-wrap">
          <span className="text-text-2 text-meta md:w-24">{day(candidate.occurredOn)}</span>
          <Input
            aria-label={t('import_row_description', { description: candidate.description })}
            className="min-w-0 max-md:order-first max-md:col-span-full md:flex-1 md:basis-44"
            maxLength={MAX_DESCRIPTION}
            disabled={!selectable}
            value={row.description}
            onChange={(event) => {
              onChange(key, { description: event.target.value });
            }}
          />
          <Select
            aria-label={t('import_row_category', { description: candidate.description })}
            className="max-w-full max-md:order-1 md:w-auto"
            disabled={!selectable}
            value={row.category}
            onChange={(event) => {
              onChange(key, {
                category: event.target.value as ExpenseCategory,
                categoryChosen: true,
              });
            }}
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </Select>
          {envelopes.length > 1 && (
            <div className="max-w-full min-w-0 max-md:order-1">
              <Select
                aria-label={t('import_row_envelope', { description: candidate.description })}
                className="max-w-full md:w-auto md:max-w-56"
                disabled={!selectable}
                value={row.accountId ?? defaultId}
                onChange={(event) => {
                  const id = event.target.value;
                  onChange(key, { accountId: id === defaultId ? undefined : id });
                }}
              >
                {envelopes.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label}
                  </option>
                ))}
              </Select>
              {/* The list's own value says this to a screen reader. */}
              <p aria-hidden="true" className="text-text-2 text-label wrap-anywhere">
                {envelope?.audience}
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 md:ms-auto md:min-w-56">
            <Num className="min-w-20 text-end font-semibold">{amount}</Num>
            <StatusPill variant={statusVariant[status]}>{t(`import_status.${status}`)}</StatusPill>
          </div>
        </div>
      </div>
      {looksLike && (
        <p className="text-text-2 text-meta mt-1 ps-12 md:ps-9">
          {more > 0
            ? t('import_duplicate_of_more', { ...looksLike, count: more })
            : t('import_duplicate_of', looksLike)}
        </p>
      )}
      {errors?.map((message) => (
        <p key={message} role="alert" className="text-destructive text-label mt-1 ps-12 md:ps-9">
          {message}
        </p>
      ))}
    </li>
  );
}

/**
 * One candidate: a single line where there is room, wrapped on a phone. Memoised because the compiler
 * does not cache the rows of a list: with 1 000 of them and the CPU slowed four times, a keystroke
 * took 158 ms of script without this.
 */
export const ImportReviewRow = memo(Row);
