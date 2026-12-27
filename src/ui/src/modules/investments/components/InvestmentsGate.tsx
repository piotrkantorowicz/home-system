import { useHousehold } from '@modules/household';
import { EmptyState, PageContainer } from '@shared/components/ui';
import { Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';

/** Keeps a guest off every Investments page, also by address: the server refuses all their requests. */
export function InvestmentsGate() {
  const { t } = useTranslation('investments');
  if (useHousehold().myRole !== 'Guest') return <Outlet />;
  return (
    <PageContainer width="narrow">
      <EmptyState icon={Lock} title={t('unavailable_title')} description={t('unavailable_body')} />
    </PageContainer>
  );
}
