import { Button } from '@shared/components/ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { mealAccess } from '../../utils/householdAccess';

import type { HouseholdMember } from '@modules/household';

export interface MissingScheduleProps {
  /** The other member whose plan this is; absent = the caller. */
  member: HouseholdMember | undefined;
  myRole: string | null;
  myPersonId: string | undefined;
  onSetUp: (personId: string) => void;
}

/** Why nothing can be planned without meal times, and what this caller can do about it. */
export function MissingSchedule({ member, myRole, myPersonId, onSetUp }: MissingScheduleProps) {
  const { t } = useTranslation();
  const { canLog } = mealAccess(myRole, myPersonId, member);

  if (!member) {
    return (
      <p className="text-muted-foreground text-sm">
        {canLog ? (
          <>
            {t('meal_form.schedule_required')}{' '}
            <Link
              className="text-primary underline"
              to="/diet-planner/profile?section=meal-schedule"
            >
              {t('meal_form.configure_schedule')}
            </Link>
          </>
        ) : (
          t('meal_schedule.missing_readonly')
        )}
      </p>
    );
  }

  const name = { name: member.displayName };
  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-3 text-sm">
      <p>
        {!member.isManaged
          ? t('meal_schedule.missing_other', name)
          : canLog
            ? t('meal_schedule.missing_managed', name)
            : t('meal_schedule.missing_managed_readonly', name)}
      </p>
      {canLog && (
        <Button
          type="button"
          size="sm"
          onClick={() => {
            onSetUp(member.personId);
          }}
        >
          {t('meal_form.configure_schedule')}
        </Button>
      )}
    </div>
  );
}
