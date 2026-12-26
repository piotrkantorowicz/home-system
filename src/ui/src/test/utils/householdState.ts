import { createContext, use } from 'react';

export interface FakeHouseholdState {
  household: { id: string } | null;
  myRole: string | null;
  myPersonId: string | null;
  members: { personId: string; displayName: string; role: string; isManaged: boolean }[];
  refetch?: () => void;
}

/** Reactive stand-in for `useHousehold()`: change the provided value and consumers re-render, like the real context. */
export const HouseholdStateContext = createContext<FakeHouseholdState | null>(null);

export function useFakeHousehold(): FakeHouseholdState & { refetch: () => void } {
  const state = use(HouseholdStateContext);
  if (!state) throw new Error('Wrap in HouseholdStateContext');
  return { refetch: noRefetch, ...state };
}

function noRefetch() {
  // A provided state never reloads; a test that cares passes its own `refetch`.
}
