import { Button, Card } from '@shared/components/ui';
import { applyHere } from '@shared/lib/localPreferences';
import {
  markPreferenceChanged,
  readSyncState,
  subscribeSyncState,
  writeSyncState,
} from '@shared/lib/preferenceSync';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

import type { PreferenceDifference, PreferenceField } from '@shared/lib/preferenceSync';
import type { TFunction } from 'i18next';

const LABELS: Record<PreferenceField, string> = {
  language: 'preferences.language',
  theme: 'preferences.theme',
  palette: 'preferences.palette',
  energyUnit: 'preferences.energy',
  weightUnit: 'preferences.weight',
  volumeUnit: 'preferences.volume',
  weekStart: 'preferences.week_start',
  thinSpaceThousands: 'preferences.thin_space',
};

function valueText(t: TFunction, field: PreferenceField, value: string | boolean): string {
  switch (field) {
    case 'language':
      return value === 'pl' ? 'Polski' : 'English';
    case 'theme':
      return t(`preferences.theme_${String(value)}`);
    case 'palette':
      return t(`preferences.palette_${String(value)}`);
    case 'weekStart':
      return t(`preferences.week_${String(value)}`);
    case 'thinSpaceThousands':
      return t(value ? 'household:preferences_notice.on' : 'household:preferences_notice.off');
    default:
      return String(value);
  }
}

function dismiss() {
  const state = readSyncState();
  if (state) writeSyncState({ ...state, differences: [] });
}

function takeDeviceSettings(differences: readonly PreferenceDifference[]) {
  applyHere(Object.fromEntries(differences.map((d) => [d.field, d.device])));
  dismiss();
  for (const { field } of differences) markPreferenceChanged(field);
}

/** Shown once on a device whose own settings the account replaced. */
export function PreferencesNotice() {
  const differences = useSyncExternalStore(subscribeSyncState, () => readSyncState()?.differences);

  // The live region is there before the notice is, or a screen reader would not read the notice out.
  return (
    <div aria-live="polite">
      {differences?.length ? <Notice differences={differences} /> : null}
    </div>
  );
}

function Notice({ differences }: { differences: readonly PreferenceDifference[] }) {
  const { t } = useTranslation();
  return (
    <section
      aria-labelledby="preferences-notice-title"
      className="fixed inset-x-3 bottom-28 z-40 md:inset-x-auto md:right-6 md:bottom-6 md:w-104"
    >
      <Card className="flex max-h-[60vh] flex-col gap-3 overflow-auto p-5 shadow-lg">
        <h2 id="preferences-notice-title" className="text-15px font-bold">
          {t('household:preferences_notice.title')}
        </h2>
        <p className="text-text-2 text-13px">{t('household:preferences_notice.body')}</p>
        <ul className="text-13px flex flex-col gap-1">
          {differences.map(({ field, device, account }) => (
            <li key={field}>
              {t('household:preferences_notice.difference', {
                setting: t(LABELS[field]),
                device: valueText(t, field, device),
                account: valueText(t, field, account),
              })}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              takeDeviceSettings(differences);
            }}
          >
            {t('household:preferences_notice.use_device')}
          </Button>
          <Button variant="outline" onClick={dismiss}>
            {t('household:preferences_notice.keep')}
          </Button>
        </div>
      </Card>
    </section>
  );
}
