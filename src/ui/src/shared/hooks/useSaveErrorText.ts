import { isForbidden } from '@shared/api/httpError';
import { useTranslation } from 'react-i18next';

/** For modules with their own namespace: a refused save names the missing permission, any other shows `fallback`. */
export function useSaveErrorText() {
  const { t } = useTranslation();
  return (error: unknown, fallback: string) =>
    isForbidden(error) ? t('common.forbidden_action') : fallback;
}
