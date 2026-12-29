import {
  AlertCircle,
  BarChart3,
  Bell,
  CalendarPlus,
  Droplet,
  Mail,
  Trophy,
  UserCheck,
  Utensils,
  UserX,
} from 'lucide-react';

import type { LucideIcon } from 'lucide-react';

export interface TypeMeta {
  icon: LucideIcon;
  labelKey: string; // i18n key under the 'notifications' namespace
  /** Where activating the item leads, with the visible action label. Omitted when there is none. */
  destination?: { href: string; actionKey: string };
}

const TODAY = { href: '/diet-planner', actionKey: 'actions.open_today' };
const NUTRITION = { href: '/diet-planner/nutrition', actionKey: 'actions.see_nutrition' };
const HOUSEHOLD = { href: '/household', actionKey: 'actions.open_household' };

const REGISTRY: Record<string, TypeMeta> = {
  MealReminder: { icon: Utensils, labelKey: 'types.meal_reminder', destination: TODAY },
  MealMissed: { icon: AlertCircle, labelKey: 'types.meal_missed', destination: TODAY },
  WaterReminder: {
    icon: Droplet,
    labelKey: 'types.water_reminder',
    destination: { href: '/diet-planner/hydration', actionKey: 'actions.log_water' },
  },
  WeeklySummary: { icon: BarChart3, labelKey: 'types.weekly_summary', destination: NUTRITION },
  GoalMilestone: { icon: Trophy, labelKey: 'types.goal_milestone', destination: NUTRITION },
  MealsPlanned: {
    icon: CalendarPlus,
    labelKey: 'types.meals_planned',
    destination: { href: '/diet-planner/calendar', actionKey: 'actions.open_calendar' },
  },
  HouseholdInvitationReceived: {
    icon: Mail,
    labelKey: 'types.household_invitation_received',
    destination: HOUSEHOLD,
  },
  HouseholdInvitationAccepted: {
    icon: UserCheck,
    labelKey: 'types.household_invitation_accepted',
    destination: HOUSEHOLD,
  },
  HouseholdInvitationDeclined: {
    icon: UserX,
    labelKey: 'types.household_invitation_declined',
    destination: HOUSEHOLD,
  },
};

const FALLBACK: TypeMeta = { icon: Bell, labelKey: 'types.unknown' };

export function getTypeMeta(type: string): TypeMeta {
  return REGISTRY[type] ?? FALLBACK;
}
