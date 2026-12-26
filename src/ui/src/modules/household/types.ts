import type { components } from './api/generated/schema';

export type Household = components['schemas']['MyHouseholdDto'];
export type HouseholdMember = components['schemas']['HouseholdMemberDto'];
export type HouseholdRole = 'Owner' | 'Adult' | 'Child' | 'Guest';
export const HOUSEHOLD_ROLES: HouseholdRole[] = ['Owner', 'Adult', 'Child', 'Guest'];
/** The roles a managed member or an invitation can have: the server refuses Owner for both. */
export const NON_OWNER_ROLES = ['Adult', 'Child', 'Guest'] as const satisfies HouseholdRole[];
