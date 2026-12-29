import { Banner, Button } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { useTranslation } from 'react-i18next';

import type { WeekCopyMeal } from '@modules/diet-planner/utils/copyMeals';

interface MissedMealsProps {
  meals: WeekCopyMeal[];
  onClose: () => void;
}

/** Names the meals that a week copy did not save. It stays until it is closed. */
export function MissedMeals({ meals, onClose }: MissedMealsProps) {
  const { t } = useTranslation();
  const { dayShort } = useFormat();

  return (
    <Banner
      variant="error"
      title={t('calendar.copy_week.missing', { count: meals.length })}
      className="mb-4"
    >
      <p>{t('calendar.copy_week.missing_hint')}</p>
      <ul className="text-foreground mt-2 space-y-1">
        {meals.map((meal) => (
          <li key={meal.id} className="wrap-anywhere">
            {[dayShort(meal.date), meal.slotName, meal.recipeName].filter(Boolean).join(' · ')}
          </li>
        ))}
      </ul>
      <Button variant="outline" size="sm" className="mt-3 max-md:min-h-11" onClick={onClose}>
        {t('common.close')}
      </Button>
    </Banner>
  );
}
