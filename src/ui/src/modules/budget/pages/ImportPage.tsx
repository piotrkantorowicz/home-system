import { useHousehold } from '@modules/household';
import { isForbidden, loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Banner,
  Button,
  EmptyState,
  Field,
  PageContainer,
  PageHeader,
  Select,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { useRequestId } from '@shared/hooks/useRequestId';
import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { errorProblem, errorStatus } from '../api/client';
import { useAccountsQuery, useImportMutation, useStatementPreviewMutation } from '../api/queries';
import { ImportIssues } from '../components/ImportIssues';
import { ImportReviewList } from '../components/ImportReviewList';
import { NoEnvelopes } from '../components/NoEnvelopes';
import { StatementFileInput } from '../components/StatementFileInput';
import { useEnvelopeLabel } from '../hooks/useEnvelopeLabel';
import { importRows, isSelectable, reviewRows, rowErrors, rowLimit } from '../lib/imports';
import { readLastEnvelope, rememberEnvelope } from '../lib/lastEnvelope';

import type { ImportParties, ReviewRow } from '../lib/imports';
import type { Account, ImportRowInput, StatementPreview } from '../types';

type Step =
  | { kind: 'upload' }
  | { kind: 'review'; preview: StatementPreview; rows: ReviewRow[] }
  | { kind: 'done'; count: number; links: ListLink[] };

/** Where imported rows can be seen: one expense list per privacy scope and owner. */
interface ListLink {
  href: string;
  label: string;
}

type Failure =
  | 'preview'
  | 'unreadable'
  | 'conflict'
  | 'rows'
  | 'import'
  | 'forbidden'
  | { total: number; max: number }
  | null;

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 1000;

export default function ImportPage() {
  const { t } = useTranslation('budget');
  const { t: tCommon } = useTranslation();
  const { dayShort, money, number } = useFormat();
  const { members, myPersonId } = useHousehold();
  const accounts = useAccountsQuery();
  const preview = useStatementPreviewMutation();
  const importMutation = useImportMutation();
  const requestId = useRequestId();
  const envelopeLabel = useEnvelopeLabel();

  const envelopes = (accounts.data ?? []).filter((a) => !a.isArchived);
  const adults = members.filter((m) => m.role === 'Owner' || m.role === 'Adult');
  // Starts with the envelope used last, as long as it can still be chosen.
  const [accountId, setAccountId] = useState(() => readLastEnvelope(myPersonId) ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [funding, setFunding] = useState<'Individual' | 'HouseholdFunds'>('Individual');
  const [payer, setPayer] = useState(myPersonId ?? '');
  const [step, setStep] = useState<Step>({ kind: 'upload' });
  const [failure, setFailure] = useState<Failure>(null);
  const [errors, setErrors] = useState<Map<string, string[]>>(new Map());

  const chosenAccount =
    envelopes.find((a) => a.id === accountId) ??
    envelopes.find((a) => a.visibility === 'Household') ??
    envelopes[0];
  const personal = chosenAccount?.visibility === 'Personal';
  const parties: ImportParties = {
    fundingSource: funding,
    paidByPersonId: payer || (adults[0]?.personId ?? ''),
    participantIds: adults.map((m) => m.personId),
  };
  // Funding and payer matter as soon as any row goes to a shared envelope.
  const sharedRows =
    step.kind === 'review' &&
    step.rows.some((r) => envelopes.find((a) => a.id === r.accountId)?.visibility === 'Household');
  // A list opens on one side and one month: a personal envelope is not in the shared view, nor in
  // another owner's, and imported rows are often older than the current month.
  const listLinks = (rows: ImportRowInput[], defaultId: string): ListLink[] => {
    const byOwner = new Map<string | null, Set<string>>();
    for (const row of rows) {
      const target = envelopes.find((a) => a.id === (row.accountId ?? defaultId));
      const owner = target?.visibility === 'Personal' ? target.ownerPersonId : null;
      byOwner.set(owner, (byOwner.get(owner) ?? new Set()).add(row.occurredOn.slice(0, 7)));
    }
    return [...byOwner].map(([owner, months]) => {
      const mine = owner === myPersonId;
      const query = new URLSearchParams();
      if (owner) query.set('scope', 'personal');
      if (owner && !mine) query.set('owner', owner);
      query.set('month', [...months].sort().at(-1) ?? '');
      const name = members.find((x) => x.personId === owner)?.displayName ?? '';
      const label = !owner
        ? t('import_view_shared')
        : mine
          ? t('import_view_mine')
          : t('import_view_of', { name });
      return { href: `/budget/expenses${query.size > 0 ? `?${query.toString()}` : ''}`, label };
    });
  };
  const tooLarge = file !== null && file.size > MAX_FILE_BYTES;

  /** Another file or envelope: what was said about the last one no longer holds. */
  const startOver = () => {
    setStep({ kind: 'upload' });
    setFailure(null);
    setErrors(new Map());
  };

  const handlePreview = (previous: ReviewRow[] = []) => {
    if (!file || !chosenAccount || tooLarge) return;
    setFailure(null);
    setErrors(new Map());
    preview.mutate(
      { accountId: chosenAccount.id, file },
      {
        onSuccess: (data) => {
          setStep({ kind: 'review', preview: data, rows: reviewRows(data.candidates, previous) });
        },
        onError: (error) => {
          if (isForbidden(error)) setFailure('forbidden');
          else if (errorStatus(error) !== 422) setFailure('preview');
          else setFailure(rowLimit(errorProblem(error)) ?? 'unreadable');
        },
      },
    );
  };

  // A rejected import writes nothing; the review step stays as it was, edits included.
  const handleImport = (payload: ImportRowInput[]) => {
    if (!chosenAccount || payload.length === 0) return;
    setFailure(null);
    setErrors(new Map());
    importMutation.mutate(
      {
        requestId: requestId.idFor(JSON.stringify([chosenAccount.id, payload])),
        accountId: chosenAccount.id,
        rows: payload,
      },
      {
        onSuccess: (result) => {
          requestId.reset();
          rememberEnvelope(myPersonId, chosenAccount.id);
          setStep({
            kind: 'done',
            count: result.expenseIds.length,
            links: listLinks(payload, chosenAccount.id),
          });
        },
        onError: (error) => {
          const status = errorStatus(error);
          const perRow = rowErrors(errorProblem(error), payload);
          if (isForbidden(error)) setFailure('forbidden');
          else if (status === 409) setFailure('conflict');
          else if (perRow.size > 0) {
            setErrors(perRow);
            setFailure('rows');
          } else setFailure('import');
        },
      },
    );
  };

  const updateRow = (sourceKey: string, change: Partial<ReviewRow>) => {
    if (step.kind !== 'review') return;
    setStep({
      ...step,
      rows: step.rows.map((r) => (r.candidate.sourceKey === sourceKey ? { ...r, ...change } : r)),
    });
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('import_title')}
        subtitle={t('import_subtitle')}
        breadcrumb={[
          { label: t('expenses'), href: '/budget/expenses' },
          { label: t('import_title') },
        ]}
      />

      <LoadError queries={[accounts]} />
      {loadFailed(accounts) ? null : accounts.isSuccess && envelopes.length === 0 ? (
        <NoEnvelopes />
      ) : step.kind === 'done' ? (
        <div className="space-y-4">
          <EmptyState
            icon={FileUp}
            title={t('import_done_title', { count: step.count })}
            description={t('import_done_body')}
            action={
              step.links.length === 1 && step.links[0]
                ? { label: t('import_view_expenses'), href: step.links[0].href }
                : undefined
            }
          />
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            {step.links.length > 1 &&
              step.links.map((link) => (
                <Link
                  key={link.href}
                  to={link.href}
                  className="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center rounded-sm text-sm font-semibold underline focus-visible:ring-2 focus-visible:outline-none"
                >
                  {link.label}
                </Link>
              ))}
            <Button
              variant="outline"
              onClick={() => {
                setFile(null);
                startOver();
              }}
            >
              {t('import_another')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <form
            className="mb-6 grid gap-4 sm:grid-cols-2"
            aria-label={t('import_title')}
            onSubmit={(event) => {
              event.preventDefault();
              // Previewing the same file again keeps the review edits; a new file or envelope resets.
              handlePreview(step.kind === 'review' ? step.rows : []);
            }}
          >
            <Field id="import-envelope" label={t('envelope')} hint={t('import_envelope_hint')}>
              <Select
                id="import-envelope"
                value={chosenAccount?.id ?? ''}
                onChange={(event) => {
                  setAccountId(event.target.value);
                  startOver();
                }}
              >
                {envelopes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {envelopeLabel(a)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="import-file"
              label={t('import_file')}
              hint={t('import_file_hint', { rows: number(MAX_ROWS) })}
              error={tooLarge ? t('import_file_too_large') : undefined}
              // A long file name is cut off instead of widening the form.
              className="min-w-0"
            >
              <StatementFileInput
                id="import-file"
                file={file}
                invalid={tooLarge}
                onSelect={(chosen) => {
                  setFile(chosen);
                  startOver();
                }}
              />
            </Field>
            {(!personal || sharedRows) && (
              <>
                <Field id="import-funding" label={t('import_funding')}>
                  <Select
                    id="import-funding"
                    value={funding}
                    onChange={(event) => {
                      setFunding(event.target.value as 'Individual' | 'HouseholdFunds');
                    }}
                  >
                    <option value="Individual">{t('import_funding_individual')}</option>
                    <option value="HouseholdFunds">{t('import_funding_household')}</option>
                  </Select>
                </Field>
                {funding === 'Individual' && (
                  <Field id="import-payer" label={t('import_payer')} hint={t('import_split_hint')}>
                    <Select
                      id="import-payer"
                      value={parties.paidByPersonId}
                      onChange={(event) => {
                        setPayer(event.target.value);
                      }}
                    >
                      {adults.map((m) => (
                        <option key={m.personId} value={m.personId}>
                          {m.personId === myPersonId ? t('you') : m.displayName}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </>
            )}
            <div className="sm:col-span-2">
              <Button
                type="submit"
                variant={step.kind === 'review' ? 'outline' : 'default'}
                disabled={!file || !chosenAccount || tooLarge || preview.isPending}
              >
                {t(step.kind === 'review' ? 'import_preview_again' : 'import_preview')}
              </Button>
            </div>
          </form>

          {failure === 'forbidden' && (
            <Banner variant="error">{tCommon('common.forbidden_action')}</Banner>
          )}
          {failure === 'preview' && <Banner variant="error">{t('import_preview_error')}</Banner>}
          {failure === 'unreadable' && <Banner variant="error">{t('import_unreadable')}</Banner>}
          {failure !== null && typeof failure === 'object' && (
            <Banner variant="error">
              {t('import_too_many_rows', {
                count: failure.total,
                total: number(failure.total),
                max: number(failure.max),
              })}
            </Banner>
          )}

          {step.kind === 'review' && (
            <Review
              step={step}
              failure={failure}
              errors={errors}
              parties={parties}
              envelopes={envelopes}
              defaultId={chosenAccount?.id ?? ''}
              pending={importMutation.isPending || preview.isPending}
              dayShort={dayShort}
              money={money}
              onChange={updateRow}
              onImport={handleImport}
              onPreviewAgain={() => {
                handlePreview(step.rows);
              }}
            />
          )}
        </>
      )}
    </PageContainer>
  );
}

interface ReviewProps {
  step: Extract<Step, { kind: 'review' }>;
  failure: Failure;
  errors: Map<string, string[]>;
  parties: ImportParties;
  envelopes: Account[];
  defaultId: string;
  pending: boolean;
  dayShort: (day: string) => string;
  money: (amount: string) => string;
  onChange: (sourceKey: string, change: Partial<ReviewRow>) => void;
  onImport: (payload: ImportRowInput[]) => void;
  onPreviewAgain: () => void;
}

function Review({
  step,
  failure,
  errors,
  parties,
  envelopes,
  defaultId,
  pending,
  dayShort,
  money,
  onChange,
  onImport,
  onPreviewAgain,
}: ReviewProps) {
  const { t } = useTranslation('budget');
  const { preview, rows } = step;
  const payload = importRows(rows, parties, envelopes, defaultId);
  const selectable = rows.filter((r) => isSelectable(r.candidate)).length;

  return (
    <section aria-label={t('import_review')} className="space-y-4">
      <p className="text-text-2 text-meta">
        {t('import_summary', {
          profile: preview.profile,
          from: preview.periodFrom ? dayShort(preview.periodFrom) : '—',
          to: preview.periodTo ? dayShort(preview.periodTo) : '—',
          count: preview.candidates.length,
          selectable,
        })}
      </p>

      {failure === 'conflict' && (
        <Banner variant="warning" onRetry={onPreviewAgain} retryLabel={t('import_preview_again')}>
          {t('import_conflict')}
        </Banner>
      )}
      {failure === 'rows' && <Banner variant="error">{t('import_rows_rejected')}</Banner>}
      {failure === 'import' && <Banner variant="error">{t('import_error')}</Banner>}
      {preview.issues.length > 0 && <ImportIssues issues={preview.issues} />}

      {rows.length === 0 ? (
        <p>{t('import_no_candidates')}</p>
      ) : (
        <ImportReviewList
          rows={rows}
          errors={errors}
          envelopes={envelopes}
          defaultId={defaultId}
          onChange={onChange}
        />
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

      <div className="flex justify-end">
        <Button
          disabled={payload.length === 0 || pending}
          onClick={() => {
            onImport(payload);
          }}
        >
          {t('import_confirm', { count: payload.length })}
        </Button>
      </div>
    </section>
  );
}
