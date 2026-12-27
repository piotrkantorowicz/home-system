import { Banner, Button } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useTranslation } from 'react-i18next';

import { useCopyLimitsMutation } from '../api/queries';
import { formatMonth, shiftMonth } from '../lib/dates';
import { canCopyLimits } from '../lib/limits';

import type { SummaryScope } from '../api/queries';
import type { LimitedEnvelope } from '../lib/limits';

interface CopyLimitsOfferProps {
  month: string;
  scope: SummaryScope;
  owner: string | null;
  /** The shown month's envelopes, unfiltered. */
  envelopes: LimitedEnvelope[];
  /** The month before, for the same scope; empty until it has loaded. */
  previousEnvelopes: LimitedEnvelope[];
}

export function CopyLimitsOffer({
  month,
  scope,
  owner,
  envelopes,
  previousEnvelopes,
}: CopyLimitsOfferProps) {
  const { t, i18n } = useTranslation('budget');
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  // The toast is the hook's: the refetch removes this offer before a per-call callback would run.
  const mutation = useCopyLimitsMutation((count) => {
    toast.success(count === 0 ? t('limits_copied_none') : t('limits_copied', { count }));
  });

  if (!canCopyLimits(envelopes, previousEnvelopes)) return null;

  return (
    <div className="border-border space-y-2 rounded-xl border p-4">
      <p className="text-text-2 text-sm">
        {t('copy_limits_hint', {
          month: formatMonth(month, i18n.language),
          previous: formatMonth(shiftMonth(month, -1), i18n.language),
        })}
      </p>
      {mutation.isError && (
        <Banner variant="error">{saveErrorText(mutation.error, t('copy_limits_error'))}</Banner>
      )}
      <Button
        variant="outline"
        size="sm"
        disabled={mutation.isPending}
        onClick={() => {
          mutation.mutate({ month, scope, owner });
        }}
      >
        {t('copy_limits')}
      </Button>
    </div>
  );
}
