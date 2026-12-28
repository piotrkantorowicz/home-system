import { useHydrationConfig } from '@modules/diet-planner/api/hooks/useHydration';
import { useWaterActions } from '@modules/diet-planner/api/hooks/useWaterActions';
import { DEFAULT_GLASS_ML } from '@modules/diet-planner/components/GlassRow';
import { WaterCustomAmountPopover } from '@modules/diet-planner/components/WaterCustomAmountPopover';
import { Button } from '@shared/components/ui';
import { Droplet } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/**
 * Opens the amount popover in place. Nothing while water tracking is off (the summary links to its
 * settings) or while the settings load. When they fail to load it stays, so that water can still be logged.
 */
export function LogWaterButton({ date }: { date: string }) {
  const { t } = useTranslation();
  const { data: config, isPending } = useHydrationConfig();
  const { add } = useWaterActions(date);

  if (isPending || config?.trackWaterIntake === false) return null;

  return (
    <WaterCustomAmountPopover
      presets={[...new Set([config?.glassSizeMl ?? DEFAULT_GLASS_ML, 500, 750])]}
      onAdd={add}
      trigger={
        <Button type="button" size="xl" variant="outline">
          <Droplet className="size-4" />
          {t('dashboard.log_water')}
        </Button>
      }
    />
  );
}
