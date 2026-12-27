import { useHousehold } from '@modules/household';
import { EmptyState, PageContainer } from '@shared/components/ui';
import { Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';

import { canWriteLibrary } from '../utils/householdAccess';

/** Keeps a guest off the pages that only add something: the server refuses each of their saves. */
export function WritersOnly() {
  const { t } = useTranslation();
  if (canWriteLibrary(useHousehold().myRole)) return <Outlet />;
  return (
    <PageContainer>
      <EmptyState
        icon={Lock}
        title={t('common.forbidden_action')}
        description={t('guest_access.body')}
        action={{ label: t('guest_access.back'), href: '/diet-planner' }}
      />
    </PageContainer>
  );
}
