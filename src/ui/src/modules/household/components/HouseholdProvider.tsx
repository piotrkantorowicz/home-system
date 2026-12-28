import { SETTINGS_HREF } from '@shared/components/layout/navModel';
import { HouseholdRoleContext } from '@shared/context/HouseholdRoleContext';
import { ModuleLabelsContext } from '@shared/context/ModuleLabelsContext';
import { NavigationAccessContext } from '@shared/context/NavigationAccessContext';
import { useTranslation } from 'react-i18next';

import { useHouseholdQuery } from '../api/queries';
import { HouseholdContext } from '../hooks/useHousehold';
import { useHouseholdSwitch } from '../hooks/useHouseholdSwitch';
import { useMembershipCheck } from '../hooks/useMembershipCheck';

import type { ReactNode } from 'react';

export function HouseholdProvider({ children }: { children: ReactNode }) {
  const query = useHouseholdQuery();
  const { t } = useTranslation('household');
  const household = query.data?.household ?? null;
  useMembershipCheck(household !== null);
  useHouseholdSwitch(household?.id);
  // TanStack's own function is stable, so the compiler keeps the `refetch` below stable too.
  // Effects depend on it: a new one per render would run them again after every failed reload.
  const { refetch: reload } = query;
  return (
    <HouseholdContext
      value={{
        household,
        myRole: household?.myRole ?? null,
        myPersonId: query.data?.myPersonId ?? null,
        members: household?.members ?? [],
        isLoading: query.isPending,
        // Only a failed first load: a failed background refetch must not replace the page.
        isError: query.isLoadingError,
        refetch: () => {
          void reload();
        },
      }}
    >
      <HouseholdRoleContext value={household?.myRole ?? null}>
        <ModuleLabelsContext value={household ? { household: household.name } : {}}>
          <NavigationAccessContext
            value={
              household
                ? null
                : {
                    allowedPaths: ['/household', SETTINGS_HREF],
                    reason: t(
                      query.isPending ? 'loading' : query.isError ? 'load_error' : 'setup_required',
                    ),
                  }
            }
          >
            {children}
          </NavigationAccessContext>
        </ModuleLabelsContext>
      </HouseholdRoleContext>
    </HouseholdContext>
  );
}
