import { Button } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Ticking several rows in a row is announced once. */
const ANNOUNCE_AFTER_MS = 700;

export interface ImportBarProps {
  ref: React.Ref<HTMLDivElement>;
  /** The budget's, once it is loaded. */
  currency: string | undefined;
  count: number;
  /** API decimal string. */
  total: string;
  /** Selected rows the filter does not show. */
  hidden: number;
  disabled: boolean;
  onImport: () => void;
}

/** Stays at the foot of the screen while the rows scroll: what is selected, and the Import button. */
export function ImportBar({
  ref,
  currency,
  count,
  total,
  hidden,
  disabled,
  onImport,
}: ImportBarProps) {
  const { t } = useTranslation('budget');
  const { money } = useFormat();
  const selected = t('import_selected', { count });
  const [announced, setAnnounced] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setAnnounced(selected);
    }, ANNOUNCE_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [selected]);

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label={t('import_bar_label')}
      className="border-border bg-card above-tab-bar sticky z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border p-2 shadow-lg md:p-3"
    >
      <div className="text-meta min-w-0">
        <p className="flex flex-wrap gap-x-2 max-md:flex-col">
          <span className="font-semibold">{selected}</span>
          <span className="font-semibold whitespace-nowrap tabular-nums">
            {money(total, currency ? { currency } : undefined)}
          </span>
        </p>
        {hidden > 0 && (
          <p className="text-text-2">{t('import_selected_hidden', { count: hidden })}</p>
        )}
      </div>
      {/* Only the count is announced: it changes when the person ticks, and not as they type. */}
      <p role="status" className="sr-only">
        {announced}
      </p>
      <Button className="ms-auto" disabled={disabled} onClick={onImport}>
        {t('import_confirm', { count })}
      </Button>
    </div>
  );
}
