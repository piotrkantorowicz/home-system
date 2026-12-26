import { useGoals } from '@modules/diet-planner/api/hooks/useGoals';
import { useProfile } from '@modules/diet-planner/api/hooks/useProfile';
import { useWeightPrediction } from '@modules/diet-planner/api/hooks/useWeightPrediction';
import { normalizeWeight } from '@modules/diet-planner/utils/normalizeWeight';
import { Banner, Button, Card, MetricTile } from '@shared/components/ui';
import { formatNumber, formatSigned } from '@shared/lib/utils';
import { useTranslation } from 'react-i18next';

// The same tolerance as the server's goal date estimate.
const AT_TARGET_TOLERANCE_KG = 0.01;

/** The warning for a calorie balance that moves the weight away from the target. */
function contradictionKey(
  balance: number,
  currentWeightKg: number | string | null | undefined,
  targetWeightKg: number | string | null | undefined,
) {
  if (currentWeightKg === null || currentWeightKg === undefined) return null;
  if (targetWeightKg === null || targetWeightKg === undefined) return null;
  const toTarget = normalizeWeight(targetWeightKg) - normalizeWeight(currentWeightKg);
  if (toTarget >= AT_TARGET_TOLERANCE_KG && balance > 0) {
    return 'profile.overview.warning_target_above';
  }
  if (toTarget <= -AT_TARGET_TOLERANCE_KG && balance < 0) {
    return 'profile.overview.warning_target_below';
  }
  return null;
}

export function EnergyModel() {
  const { t, i18n } = useTranslation();
  const { data: profile } = useProfile();
  const { data: goals } = useGoals();
  const { data: prediction } = useWeightPrediction(goals?.dailyCalorieTarget ?? null);

  // Positive is a deficit, negative a surplus.
  const balance = Math.round(prediction?.dailyDeficit ?? 0);
  const warning = contradictionKey(balance, profile?.currentWeightKg, profile?.targetWeightKg);
  const goalDate = prediction?.estimatedGoalDate
    ? new Intl.DateTimeFormat(i18n.language, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        // A date without a time is read as UTC midnight, so it is formatted in UTC too.
        timeZone: 'UTC',
      }).format(new Date(prediction.estimatedGoalDate))
    : null;

  return (
    <Card className="p-22px flex flex-col gap-4">
      <div>
        <div className="text-15px font-bold">{t('profile.overview.energy_model')}</div>
        <div className="text-muted-foreground text-12-5px">
          {t('profile.overview.energy_model_sub')}
        </div>
      </div>
      {prediction && warning ? <Banner variant="warning">{t(warning)}</Banner> : null}
      {prediction ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <MetricTile label="BMR" value={formatNumber(prediction.bmr)} hint="kcal" />
          <MetricTile label="TDEE" value={formatNumber(prediction.tdee)} hint="kcal" />
          <MetricTile
            label={t(
              balance < 0 ? 'profile.overview.daily_surplus' : 'profile.overview.daily_deficit',
            )}
            value={formatSigned(-prediction.dailyDeficit)}
            accent={balance > 0 && profile && !warning ? 'good' : 'default'}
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
          {goalDate ? (
            <MetricTile
              label={t('profile.overview.goal_date')}
              value={goalDate}
              className="col-span-2 sm:col-span-3"
            />
          ) : null}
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
