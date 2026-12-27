import { useOnline } from '@shared/hooks/useOnline';
import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';

function PageLoading() {
  const { t } = useTranslation();
  const online = useOnline();
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 p-8 text-center">
      {online ? (
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-current border-r-transparent" />
      ) : (
        // A detail page waits for the connection and then loads by itself.
        <p className="text-muted-foreground">{t('common.offline.page')}</p>
      )}
    </div>
  );
}

export function SuspenseWrapper({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageLoading />}>{children}</Suspense>;
}
