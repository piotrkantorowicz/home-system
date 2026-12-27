import { useOnline } from '@shared/hooks/useOnline';
import { WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** One line above the page while the device has no connection. */
export function OfflineBanner() {
  const { t } = useTranslation();
  const online = useOnline();
  return (
    // Always there: a live region announces only what changes inside it.
    <div role="status">
      {online ? null : (
        <p className="bg-secondary text-foreground flex items-center justify-center gap-2 border-b px-4 py-2 text-center text-sm">
          <WifiOff className="size-4 shrink-0" aria-hidden />
          {t('common.offline.banner')}
        </p>
      )}
    </div>
  );
}
