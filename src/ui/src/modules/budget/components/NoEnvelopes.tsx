import { EmptyState } from '@shared/components/ui';
import { Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Shown in place of a form that needs an envelope while there is none to choose. */
export function NoEnvelopes() {
  const { t } = useTranslation('budget');
  return (
    <EmptyState
      icon={Wallet}
      title={t('no_envelopes_to_use_title')}
      description={t('no_envelopes_to_use_body')}
      action={{ label: t('go_to_envelopes'), href: '/budget/envelopes' }}
    />
  );
}
