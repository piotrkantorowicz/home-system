import { useNotificationStream } from '@modules/notifications/api/hooks/useNotificationStream';
import { AssistantPanel } from '@shared/assistant/AssistantPanel';
import { usePreferenceEffects } from '@shared/hooks/usePreferences';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from 'react-oidc-context';
import { Outlet, useLocation } from 'react-router-dom';

import { BottomTabBar } from './BottomTabBar';
import { CommandPalette } from './CommandPalette';
import { Header } from './Header';
import { LeaveGuard } from './LeaveGuard';
import { OfflineBanner } from './OfflineBanner';
import { PageTitle } from './PageTitle';
import { Sidebar } from './Sidebar';
import { getActiveModule, isSwitcherModule, LAST_MODULE_STORAGE_KEY } from './navModel';

const MAIN_CONTENT_ID = 'main-content';

export function AppShell() {
  const { t } = useTranslation();
  const auth = useAuth();
  const location = useLocation();

  useNotificationStream(auth.isAuthenticated);
  usePreferenceEffects();

  // Remember the last module actually visited, so `/` can redirect back to it.
  useEffect(() => {
    const mod = getActiveModule(location.pathname);
    if (!mod || !isSwitcherModule(mod)) return;
    try {
      window.localStorage.setItem(LAST_MODULE_STORAGE_KEY, mod.name);
    } catch {
      // storage unavailable — "/" falls back to the first registered module
    }
  }, [location.pathname]);

  return (
    <div className="flex h-screen overflow-hidden">
      <PageTitle />
      <LeaveGuard />
      {/* Focuses the content itself: a followed hash would become part of the router's URL. */}
      <a
        href={`#${MAIN_CONTENT_ID}`}
        onClick={(event) => {
          event.preventDefault();
          document.getElementById(MAIN_CONTENT_ID)?.focus();
        }}
        // The global outline is its focus ring. The padding has to follow `not-sr-only`, which
        // would reset it.
        className="bg-card text-foreground sr-only z-50 rounded-md font-semibold shadow-lg focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:px-4 focus:py-2"
      >
        {t('common.skip_to_content')}
      </a>
      {/* Desktop: one 240px sidebar. Below md it gives way to the floating bottom tab bar and
          the mobile header (which holds the module switcher). */}
      <Sidebar />

      <div className="flex flex-1 flex-col overflow-hidden">
        <Header />
        <OfflineBanner />
        <main
          id={MAIN_CONTENT_ID}
          tabIndex={-1}
          className="ambient-bg flex-1 overflow-auto pb-28 md:pb-0"
        >
          <div className="relative z-10">
            <Outlet />
          </div>
        </main>
      </div>

      <BottomTabBar />
      <CommandPalette />
      {auth.user?.profile.sub ? (
        <AssistantPanel key={auth.user.profile.sub} subject={auth.user.profile.sub} />
      ) : null}
    </div>
  );
}
