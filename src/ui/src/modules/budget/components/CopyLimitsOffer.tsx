import { Banner, Button } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCopyLimitsMutation } from '../api/queries';
import { shiftMonth } from '../lib/dates';
import { isCopyOfferHidden, rememberHiddenCopyOffer } from '../lib/hiddenCopyOffer';
import { canCopyLimits } from '../lib/limits';

import type { SummaryScope } from '../api/queries';
import type { LimitedEnvelope } from '../lib/limits';

interface CopyLimitsOfferProps {
  /** The person looking at the page, who can hide the offer for this month and view. */
  personId: string | null;
  householdId: string | null;
  month: string;
  scope: SummaryScope;
  owner: string | null;
  /** The shown month's envelopes, unfiltered. */
  envelopes: LimitedEnvelope[];
  /** The month before, for the same scope; empty until it has loaded. */
  previousEnvelopes: LimitedEnvelope[];
  /** Called when the person hides the offer, to move focus off the button that goes away. */
  onHide: () => void;
}

export function CopyLimitsOffer({
  personId,
  householdId,
  month,
  scope,
  owner,
  envelopes,
  previousEnvelopes,
  onHide,
}: CopyLimitsOfferProps) {
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const offer = { personId, householdId, month, scope, owner };
  const [hidden, setHidden] = useState(() => isCopyOfferHidden(offer));
  // The toast is the hook's: the refetch removes this offer before a per-call callback would run.
  const mutation = useCopyLimitsMutation((count) => {
    toast.success(count === 0 ? t('limits_copied_none') : t('limits_copied', { count }));
  });

  if (hidden || !canCopyLimits(envelopes, previousEnvelopes)) return null;

  return (
    <div className="bg-card space-y-2 rounded-lg border p-4">
      <p className="text-text-2 text-sm">
        {t('copy_limits_hint', {
          month: fmt.month(month),
          previous: fmt.month(shiftMonth(month, -1)),
        })}
      </p>
      {mutation.isError && (
        <Banner variant="error">{saveErrorText(mutation.error, t('copy_limits_error'))}</Banner>
      )}
      <div className="flex flex-wrap gap-2">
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
        <Button
          variant="ghost"
          size="sm"
          disabled={mutation.isPending}
          onClick={() => {
            rememberHiddenCopyOffer(offer);
            setHidden(true);
            onHide();
          }}
        >
          {t('copy_limits_hide')}
        </Button>
      </div>
    </div>
  );
}
