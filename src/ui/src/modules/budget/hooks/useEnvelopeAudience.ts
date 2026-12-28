import { useHousehold } from '@modules/household';
import { useTranslation } from 'react-i18next';

import type { Account } from '../types';

/**
 * Who sees an envelope, on its own. A closed list cuts a long name off together with the part of the
 * label that says this, so the review writes it beside the list as well.
 */
export function useEnvelopeAudience() {
  const { t } = useTranslation('budget');
  const { members, myPersonId } = useHousehold();
  return ({ visibility, ownerPersonId }: Account) => {
    if (visibility !== 'Personal') return t('envelope_audience_shared');
    if (ownerPersonId === myPersonId) return t('envelope_audience_personal');
    const owner = members.find((m) => m.personId === ownerPersonId)?.displayName ?? '';
    return t('envelope_audience_managed', { owner });
  };
}
