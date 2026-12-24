import { NotificationsPanel } from '@modules/notifications/components/NotificationsPanel';
import { AssistantButton } from '@shared/assistant/AssistantButton';
import { useUserRoles } from '@shared/auth/useUserRoles';
import { useHouseholdRole } from '@shared/context/HouseholdRoleContext';
import { useModuleLabels } from '@shared/context/ModuleLabelsContext';
import { ChevronsUpDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from 'react-oidc-context';
import { useLocation } from 'react-router-dom';

import { ModuleSwitcher } from './ModuleSwitcher';
import { getActiveModule, isSwitcherModule, readLastModule, resolveShellModule } from './navModel';

export function Header() {
  const auth = useAuth();
  const { t } = useTranslation();
  const labels = useModuleLabels();
  const location = useLocation();
  const roles = useUserRoles();
  const householdRole = useHouseholdRole();

  if (!auth.isAuthenticated || !auth.user) {
    return null;
  }

  // A module's own route names that module even while the household role is still unknown,
  // which would hide it from resolveShellModule.
  const routeModule = getActiveModule(location.pathname);
  const mod =
    routeModule && isSwitcherModule(routeModule)
      ? routeModule
      : resolveShellModule(location.pathname, roles, householdRole, readLastModule());
  const moduleLabel = mod ? (labels[mod.name] ?? t(mod.translationKey)) : t('common.modules');

  return (
    <header
      style={{ background: 'var(--glass-bg)' }}
      className="border-border sticky top-0 z-10 flex items-center gap-4 border-b px-4 py-3.5 backdrop-blur-[14px] md:hidden"
    >
      <ModuleSwitcher activeName={mod?.name}>
        <button
          type="button"
          aria-label={`${t('common.switch_module')}: ${moduleLabel}`}
          className="hover:bg-secondary focus-visible:ring-primary -ml-1.5 flex min-h-11 min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <span className="text-section font-display truncate font-semibold tracking-tight">
            {moduleLabel}
          </span>
          <ChevronsUpDown className="text-muted-foreground size-4 flex-none" />
        </button>
      </ModuleSwitcher>

      <div className="ml-auto flex flex-none items-center gap-2.5">
        <AssistantButton className="text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:ring-primary inline-flex size-10 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none [&>svg]:size-5" />
        <NotificationsPanel />
      </div>
    </header>
  );
}
