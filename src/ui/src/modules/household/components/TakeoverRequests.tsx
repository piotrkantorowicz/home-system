import { Banner, Button } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useHouseholdMutation, useTakeoverRequests } from '../api/queries';
import { errorKey } from '../utils/errorKey';

import { ConfirmHouseholdAction } from './ConfirmHouseholdAction';

/** Managed profiles that an owner asked the caller to take over. Only for somebody without a household. */
export function TakeoverRequests() {
  const { t } = useTranslation('household');
  const toast = useToast();
  const query = useTakeoverRequests();
  const decline = useHouseholdMutation();
  const singleFlight = useSingleFlight();
  const [accepting, setAccepting] = useState<NonNullable<typeof query.data>[number] | null>(null);

  // Loading and a failed request stay visible: whoever creates a household without knowing can no longer
  // take over the profile. Most people have none, so the panel itself waits for the answer.
  if (query.isPending) return <p role="status">{t('takeover_loading')}</p>;
  if (query.isSuccess && query.data.length === 0) return null;

  return (
    <section className="bg-card border-border max-w-xl space-y-4 rounded-xl border p-6 shadow-sm">
      <div>
        <h2 className="text-xl font-semibold">{t('takeover_title')}</h2>
        <p className="text-text-2 mt-2 text-sm">{t('takeover_description')}</p>
      </div>
      {query.isError && (
        <Banner
          variant="error"
          onRetry={() => {
            void query.refetch();
          }}
          retryLabel={t('retry')}
        >
          {t('takeover_error')}
        </Banner>
      )}
      {decline.isError && <Banner variant="error">{t(errorKey(decline.error))}</Banner>}
      <ul className="divide-border divide-y">
        {query.data?.map((request) => (
          <li
            key={request.personId}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <p className="min-w-0 break-words">
              {t('takeover_from', {
                name: request.displayName,
                household: request.householdName,
                role: t(`roles.${request.role}`),
              })}
            </p>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={decline.isPending}
                onClick={() => {
                  void singleFlight(() =>
                    decline
                      .mutateAsync({ kind: 'decline-takeover', personId: request.personId })
                      .then(
                        () => {
                          toast.success(t('takeover_declined'));
                        },
                        () => undefined, // shown through decline.isError
                      ),
                  );
                }}
              >
                {t('decline')}
              </Button>
              <Button
                size="sm"
                disabled={decline.isPending}
                onClick={() => {
                  decline.reset();
                  setAccepting(request);
                }}
              >
                {t('accept')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {accepting && (
        <ConfirmHouseholdAction
          title={t('takeover_confirm_title', { name: accepting.displayName })}
          description={t('takeover_confirm', {
            name: accepting.displayName,
            household: accepting.householdName,
          })}
          action={{ kind: 'accept-takeover', personId: accepting.personId }}
          onSuccess={() => {
            toast.success(t('joined', { name: accepting.householdName }));
          }}
          onClose={() => {
            setAccepting(null);
          }}
        />
      )}
    </section>
  );
}
