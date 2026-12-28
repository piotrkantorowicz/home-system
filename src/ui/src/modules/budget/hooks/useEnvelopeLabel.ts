import { useHousehold } from '@modules/household';
import { useTranslation } from 'react-i18next';

import type { Account } from '../types';

/**
 * An envelope's name with who sees it, for lists that mix them. Somebody else's personal envelope is
 * listed only for a managed member, and every adult sees it.
 */
export function useEnvelopeLabel() {
  const { t } = useTranslation('budget');
  const { members, myPersonId } = useHousehold();
  return ({ name, visibility, ownerPersonId }: Account) => {
    if (visibility !== 'Personal') return t('envelope_shared', { name });
    if (ownerPersonId === myPersonId) return t('envelope_personal', { name });
    const owner = members.find((m) => m.personId === ownerPersonId)?.displayName ?? '';
    return t('envelope_managed', { name, owner });
  };
}
