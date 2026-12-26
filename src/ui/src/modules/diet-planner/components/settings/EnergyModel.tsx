import { useGoals } from '@modules/diet-planner/api/hooks/useGoals';
import { useWeightPrediction } from '@modules/diet-planner/api/hooks/useWeightPrediction';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Button, Card, MetricTile, Skeleton } from '@shared/components/ui';
import { formatNumber, formatSigned } from '@shared/lib/utils';
import { useTranslation } from 'react-i18next';

export function EnergyModel() {
  const { t } = useTranslation();
  const goalsQuery = useGoals();
  const predictionQuery = useWeightPrediction(goalsQuery.data?.dailyCalorieTarget ?? null);
  const prediction = predictionQuery.data;

  return (
    <Card className="p-22px flex flex-col gap-4">
      <div>
        <h3 className="text-15px font-bold">{t('profile.overview.energy_model')}</h3>
        <div className="text-muted-foreground text-12-5px">
          {t('profile.overview.energy_model_sub')}
        </div>
      </div>
      {loadFailed(goalsQuery) || loadFailed(predictionQuery) ? (
        <LoadError
          queries={[goalsQuery, predictionQuery]}
          title={t('profile.overview.energy_model')}
        />
      ) : goalsQuery.isPending || predictionQuery.isLoading ? (
        <Skeleton className="h-36 w-full" />
      ) : prediction ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <MetricTile label="BMR" value={formatNumber(prediction.bmr)} hint="kcal" />
          <MetricTile label="TDEE" value={formatNumber(prediction.tdee)} hint="kcal" />
          <MetricTile
            label={t('profile.overview.daily_deficit')}
            value={formatSigned(-prediction.dailyDeficit)}
            accent="good"
            hint="kcal"
          />
          <MetricTile
            label={t('profile.overview.weekly_change')}
            value={`${formatSigned(prediction.weeklyWeightChange)} kg`}
          />
          <MetricTile
            label={t('profile.overview.current_bmi')}
            value={prediction.currentBmi.toFixed(1)}
          />
          <MetricTile
            label={t('profile.overview.target_bmi')}
            value={prediction.targetBmi !== null ? prediction.targetBmi.toFixed(1) : '—'}
          />
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="text-muted-foreground text-12-5px">{t('profile.energy_empty')}</p>
          <Button asChild variant="outline">
            <a href="#profile-details">{t('profile.add_details')}</a>
          </Button>
        </div>
      )}
    </Card>
  );
}
