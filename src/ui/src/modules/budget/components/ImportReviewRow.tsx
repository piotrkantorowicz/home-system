import { Checkbox, Input, Num, Select, StatusPill } from '@shared/components/ui';
import { formatDayShort } from '@shared/lib/format';
import { memo, useId } from 'react';
import { useTranslation } from 'react-i18next';

import { withCurrent } from '../hooks/useCategories';
import { useEnteredAmountCheck } from '../hooks/useEnteredAmountCheck';
import { amountChange, canTick, isSelectable } from '../lib/imports';

import { ForeignAmount } from './ForeignAmount';

import type { CategoryOption } from '../hooks/useCategories';
import type { EnteredAmountCheck } from '../hooks/useEnteredAmountCheck';
import type { ReviewRow } from '../lib/imports';

const MAX_DESCRIPTION = 80;

const statusVariant = {
  New: 'good',
  PossibleDuplicate: 'over',
  AlreadyImported: 'neutral',
  VoidedEarlier: 'neutral',
} as const;

/** The envelopes that the same people see. */
export interface EnvelopeGroup {
  audience: string;
  envelopes: { id: string; name: string }[];
}

export interface ImportReviewRowProps {
  row: ReviewRow;
  /** As written. The dates are written here instead, so that only a changed row formats them. */
  amount: string;
  /** The budget's, once it is loaded. */
  currency: string | undefined;
  errors: string[] | undefined;
  envelopeGroups: EnvelopeGroup[];
  defaultId: string;
  categories: CategoryOption[];
  categoryName: (code: string) => string;
  onChange: (sourceKey: string, change: Partial<ReviewRow>) => void;
}

function Row({
  row,
  amount,
  currency,
  check,
  errors,
  envelopeGroups,
  defaultId,
  categories,
  categoryName,
  onChange,
}: ImportReviewRowProps & { check?: EnteredAmountCheck }) {
  const { t, i18n } = useTranslation('budget');
  const tickId = useId();
  const { candidate } = row;
  const key = candidate.sourceKey;
  const selectable = isSelectable(candidate);
  const status = candidate.status as keyof typeof statusVariant;
  const envelopeId = row.accountId ?? defaultId;
  const audience = envelopeGroups.find((g) =>
    g.envelopes.some((e) => e.id === envelopeId),
  )?.audience;
  const day = (value: string) => formatDayShort(value, i18n.language);
  const match = candidate.status === 'PossibleDuplicate' ? candidate.matches[0] : undefined;
  const more = candidate.matches.length - 1;
  const looksLike = match && {
    description: match.description ?? categoryName(match.category),
    day: day(match.occurredOn),
  };

  return (
    <li className="py-1.5 ps-1 pe-3 @4xl:px-3" aria-label={candidate.description}>
      <div className="flex items-start gap-1">
        {/* The box itself is small: its label is the 44 px tap area where the list is narrow. */}
        <label
          htmlFor={tickId}
          className="grid size-11 flex-none place-items-center @4xl:h-11 @4xl:w-8"
        >
          <Checkbox
            id={tickId}
            aria-label={t('import_include_row', { description: candidate.description })}
            checked={row.selected}
            // A tick already given can be taken back while the check runs again.
            disabled={!canTick(row) || (check?.status === 'checking' && !row.selected)}
            onChange={(event) => {
              onChange(key, { selected: event.target.checked });
            }}
          />
        </label>
        <div className="import-row min-w-0 flex-1">
          {/* One line of its own in a narrow list, so that neither is held to half the width. */}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 [grid-area:head] @4xl:contents">
            <span className="text-text-2 text-meta whitespace-nowrap @4xl:[grid-area:date]">
              {day(candidate.occurredOn)}
            </span>
            <div className="ms-auto flex flex-wrap items-center justify-end gap-x-2 @4xl:ms-0 @4xl:flex-nowrap @4xl:[grid-area:money]">
              <Num className="font-semibold whitespace-nowrap @4xl:ms-auto">{amount}</Num>
              <span className="@4xl:w-40 @4xl:shrink-0">
                <StatusPill variant={statusVariant[status]}>
                  {t(`import_status.${status}`)}
                </StatusPill>
              </span>
            </div>
          </div>
          <Input
            aria-label={t('import_row_description', { description: candidate.description })}
            className="min-w-0 [grid-area:note]"
            maxLength={MAX_DESCRIPTION}
            disabled={!selectable}
            value={row.description}
            onChange={(event) => {
              onChange(key, { description: event.target.value });
            }}
          />
          <Select
            aria-label={t('import_row_category', { description: candidate.description })}
            className="min-w-0 [grid-area:category]"
            disabled={!selectable}
            value={row.category}
            onChange={(event) => {
              onChange(key, {
                category: event.target.value,
                categoryChosen: true,
              });
            }}
          >
            {withCurrent(categories, row.category, categoryName).map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Select>
          {envelopeGroups.reduce((n, g) => n + g.envelopes.length, 0) > 1 && (
            // The closed list shows the name alone; who sees the envelope is written below it.
            <div className="relative min-w-0 [grid-area:envelope]">
              <Select
                aria-label={t('import_row_envelope', {
                  description: candidate.description,
                  audience,
                })}
                className="peer min-h-11 pb-3.5"
                disabled={!selectable}
                value={envelopeId}
                onChange={(event) => {
                  const id = event.target.value;
                  onChange(key, { accountId: id === defaultId ? undefined : id });
                }}
              >
                {envelopeGroups.map((group) => (
                  <optgroup key={group.audience} label={group.audience}>
                    {group.envelopes.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
              {/* The list's name says this to a screen reader. */}
              <p
                aria-hidden="true"
                className="text-text-2 text-label pointer-events-none absolute inset-x-3 bottom-0.5 truncate peer-disabled:opacity-50"
              >
                {audience}
              </p>
            </div>
          )}
        </div>
      </div>
      {candidate.kind === 'Cash' && (
        <p className="text-text-2 text-meta mt-1 ps-12 @4xl:ps-9">{t('import_cash_row')}</p>
      )}
      {check && currency && (
        <ForeignAmount
          row={row}
          currency={currency}
          check={check}
          onChange={(text) => {
            onChange(key, amountChange(text, currency));
          }}
        />
      )}
      {looksLike && (
        <p className="text-text-2 text-meta mt-1 ps-12 @4xl:ps-9">
          {more > 0
            ? t('import_duplicate_of_more', { ...looksLike, count: more })
            : t('import_duplicate_of', looksLike)}
        </p>
      )}
      {errors?.map((message) => (
        <p key={message} role="alert" className="text-destructive text-label mt-1 ps-12 @4xl:ps-9">
          {message}
        </p>
      ))}
    </li>
  );
}

function ForeignRow({ currency, ...props }: ImportReviewRowProps & { currency: string }) {
  const check = useEnteredAmountCheck(props.row, currency);
  return <Row {...props} currency={currency} check={check} />;
}

function AnyRow(props: ImportReviewRowProps) {
  const { currency, row } = props;
  return row.candidate.originalCurrency !== null && isSelectable(row.candidate) && currency ? (
    <ForeignRow {...props} currency={currency} />
  ) : (
    <Row {...props} />
  );
}

/**
 * One candidate: a single line where there is room, wrapped on a phone. Memoised because the compiler
 * does not cache the rows of a list: with 1 000 of them and the CPU slowed four times, a keystroke
 * took 158 ms of script without this.
 */
export const ImportReviewRow = memo(AnyRow);
