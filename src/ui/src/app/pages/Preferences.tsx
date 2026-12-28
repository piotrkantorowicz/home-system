import { useHousehold } from '@modules/household';
import { ChannelPreferencesSection } from '@modules/notifications';
import {
  Banner,
  Card,
  PageContainer,
  PageHeader,
  SegmentedControl,
  Switch,
} from '@shared/components/ui';
import { useTheme } from '@shared/context/ThemeContext';
import { useFormat } from '@shared/hooks/useFormat';
import {
  PALETTES,
  usePreferences,
  type Palette,
  type Preferences as Prefs,
} from '@shared/hooks/usePreferences';
import { readSyncState, subscribeSyncState } from '@shared/lib/preferenceSync';
import { cn, getInitials } from '@shared/lib/utils';
import { LogOut } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from 'react-oidc-context';
import { Link } from 'react-router-dom';

type ThemeChoice = 'light' | 'dark' | 'system';

/**
 * Swatch preview per palette and theme: [highlight, accent].
 * Light accent = `--palette-deep`, dark accent = `--color-highlight-strong`.
 * Keep in sync with the palette blocks in `src/index.css`.
 */
const PALETTE_SWATCH: Record<'light' | 'dark', Record<Palette, readonly [string, string]>> = {
  light: {
    lime: ['#e4f58a', '#4a6b1a'],
    lilac: ['#dcd6ff', '#5b4bc4'],
    peach: ['#ffd9c2', '#9a4a22'],
    ocean: ['#bdebf0', '#1d6e79'],
  },
  dark: {
    lime: ['#d4f25a', '#a9c93e'],
    lilac: ['#a99bff', '#7f6ef0'],
    peach: ['#ffaf85', '#e98b5c'],
    ocean: ['#6fd3e0', '#3fb2c2'],
  },
};

export default function Preferences() {
  const { t, i18n } = useTranslation();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { prefs, set } = usePreferences();
  const fmt = useFormat();
  const auth = useAuth();
  const unsaved = useSyncExternalStore(subscribeSyncState, () => readSyncState()?.failed);
  // Diet settings need a home: without one the link would lead back to setup.
  const { household } = useHousehold();

  const profile = auth.user?.profile;
  const displayName = profile?.name ?? profile?.preferred_username ?? profile?.email ?? 'User';

  return (
    <PageContainer className="animate-fade-in flex flex-col gap-6">
      <PageHeader
        className="mb-0"
        title={t('common.shell.settings')}
        subtitle={t('preferences.subtitle')}
        {...(household
          ? {
              details: (
                <Link
                  to="/diet-planner/profile"
                  className="text-primary focus-visible:ring-ring touch-target relative inline-block rounded text-sm hover:underline focus-visible:ring-2 focus-visible:outline-none"
                >
                  {t('common.diet_settings')} →
                </Link>
              ),
            }
          : {})}
      />

      {unsaved ? <Banner variant="warning">{t('preferences.unsaved')}</Banner> : null}

      <div className="gap-18px grid [grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr))]">
        {/* Notification channels */}
        <Card className="p-22px flex flex-col gap-4">
          <div className="text-15px font-bold">{t('preferences.notifications')}</div>
          <ChannelPreferencesSection />
        </Card>

        {/* Appearance */}
        <Card className="p-22px flex flex-col gap-4">
          <div className="text-15px font-bold">{t('preferences.appearance')}</div>

          <div>
            <div
              id="theme-label"
              className="text-muted-foreground text-11px mb-2 font-semibold uppercase"
            >
              {t('preferences.theme')}
            </div>
            <div
              role="group"
              aria-labelledby="theme-label"
              className="grid grid-cols-[repeat(auto-fit,minmax(min(4.5rem,100%),1fr))] gap-2"
            >
              {(['light', 'dark', 'system'] as ThemeChoice[]).map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={theme === choice}
                  onClick={() => {
                    setTheme(choice);
                  }}
                  className={cn(
                    'text-11px flex flex-col items-center gap-1.5 rounded-[14px] border p-2.5 font-semibold transition-colors',
                    theme === choice
                      ? 'border-primary bg-accent text-accent-foreground'
                      : 'border-border text-text-2 hover:text-foreground',
                  )}
                >
                  <span
                    className="border-border size-34px rounded-10px border"
                    style={{
                      background:
                        choice === 'light'
                          ? '#ffffff'
                          : choice === 'dark'
                            ? 'hsl(247 10% 18%)'
                            : 'linear-gradient(135deg, #ffffff 50%, hsl(247 10% 18%) 50%)',
                    }}
                  />
                  {t(`preferences.theme_${choice}`)}
                </button>
              ))}
            </div>
          </div>

          <fieldset>
            <legend className="text-muted-foreground text-11px mb-2 font-semibold uppercase">
              {t('preferences.palette')}
            </legend>
            <div className="grid grid-cols-4 gap-2">
              {PALETTES.map((palette) => {
                const [hl, deep] = PALETTE_SWATCH[resolvedTheme][palette];
                return (
                  <label
                    key={palette}
                    className={cn(
                      'text-11px has-[:focus-visible]:ring-ring flex cursor-pointer flex-col items-center gap-1.5 rounded-[14px] border p-2.5 text-center font-semibold transition-colors has-[:focus-visible]:ring-2',
                      prefs.palette === palette
                        ? 'border-primary bg-accent text-accent-foreground'
                        : 'border-border text-text-2 hover:text-foreground',
                    )}
                  >
                    <input
                      type="radio"
                      name="palette"
                      value={palette}
                      checked={prefs.palette === palette}
                      onChange={() => {
                        set('palette', palette);
                      }}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className="border-border size-34px rounded-full border"
                      style={{ background: `linear-gradient(135deg, ${hl} 50%, ${deep} 50%)` }}
                    />
                    {t(`preferences.palette_${palette}`)}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="border-border border-t pt-4">
            <div className="text-muted-foreground text-11px mb-2 font-semibold uppercase">
              {t('preferences.language')}
            </div>
            <SegmentedControl
              label={t('preferences.language')}
              value={i18n.language === 'pl' ? 'pl' : 'en'}
              onChange={(lng) => {
                void i18n.changeLanguage(lng);
              }}
              // A language taken from the browser is saved only once it is picked.
              onReselect={(lng) => {
                void i18n.changeLanguage(lng);
              }}
              options={[
                { value: 'en', label: 'English' },
                { value: 'pl', label: 'Polski' },
              ]}
            />
          </div>
        </Card>

        {/* Units & formats */}
        <Card className="p-22px flex flex-col gap-4">
          <div className="text-15px font-bold">{t('preferences.units')}</div>
          <div className="grid [grid-template-columns:repeat(auto-fit,minmax(140px,1fr))] gap-3">
            <SelectRow
              label={t('preferences.energy')}
              value={prefs.energyUnit}
              options={['kcal', 'kJ']}
              onChange={(v) => {
                set('energyUnit', v as Prefs['energyUnit']);
              }}
            />
            <SelectRow
              label={t('preferences.weight')}
              value={prefs.weightUnit}
              options={['kg', 'lb']}
              onChange={(v) => {
                set('weightUnit', v as Prefs['weightUnit']);
              }}
            />
            <SelectRow
              label={t('preferences.volume')}
              value={prefs.volumeUnit}
              options={['ml', 'L', 'oz']}
              onChange={(v) => {
                set('volumeUnit', v as Prefs['volumeUnit']);
              }}
            />
            <SelectRow
              label={t('preferences.week_start')}
              value={prefs.weekStart}
              options={['monday', 'sunday']}
              onChange={(v) => {
                set('weekStart', v as Prefs['weekStart']);
              }}
              display={(v) => t(`preferences.week_${v}`)}
            />
          </div>
          <SwitchRow
            label={t('preferences.thin_space')}
            hint={t('preferences.thin_space_hint')}
            checked={prefs.thinSpaceThousands}
            onChange={(v) => {
              set('thinSpaceThousands', v);
            }}
          />
          <p className="text-muted-foreground text-12-5px tnum">
            {t('preferences.example')}: {fmt.energy(2150)} · {fmt.weight(72.5)} · {fmt.volume(250)}
          </p>
          <Banner variant="info">{t('preferences.units_note')}</Banner>
        </Card>

        {/* Account */}
        <Card className="p-22px flex flex-col gap-3">
          <div className="text-15px font-bold">{t('preferences.account')}</div>
          <div className="border-border bg-secondary rounded-16px flex items-center gap-3 border p-3.5">
            <span
              className="rounded-13px text-14px grid size-11 flex-none place-items-center font-bold text-white"
              style={{ background: 'var(--gradient-avatar)' }}
            >
              {getInitials(displayName)}
            </span>
            <div className="min-w-0">
              <div className="text-13-5px truncate font-bold">{displayName}</div>
              {profile?.email ? (
                <div className="text-muted-foreground text-11-5px truncate">{profile.email}</div>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void auth.signoutRedirect();
            }}
            className="border-border hover:bg-muted rounded-13px text-13px flex items-center justify-between border px-3.5 py-3 font-semibold transition-colors"
          >
            {t('preferences.sign_out')}
            <LogOut className="size-4" />
          </button>

          <p className="text-muted-foreground text-12-5px">{t('preferences.delete_unavailable')}</p>
        </Card>
      </div>
    </PageContainer>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="border-border flex items-center justify-between gap-3 border-t pt-4">
      <div className="min-w-0">
        <div className="text-13px font-semibold">{label}</div>
        {hint ? <div className="text-muted-foreground text-11-5px">{hint}</div> : null}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}

function SelectRow({
  label,
  value,
  options,
  onChange,
  display,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
  display?: (v: string) => string;
}) {
  return (
    <label className="text-text-2 text-11px font-semibold uppercase">
      {label}
      <select
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        className="border-input bg-secondary text-foreground h-42px rounded-13px text-13px focus-visible:ring-ring mt-1 w-full border px-3 font-medium normal-case outline-none focus-visible:ring-2 max-md:min-h-11"
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {display ? display(o) : o}
          </option>
        ))}
      </select>
    </label>
  );
}
