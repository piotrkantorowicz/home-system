import { useIsMutating } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { useAuth } from 'react-oidc-context';

import { weekCopyKey, type WeekCopyMeal } from '../utils/copyMeals';

const PREFIX = 'home-system-week-copy:';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
// The server can still save a meal after a reload, or for a copy in another tab.
const UNFINISHED_MS = 10 * 60 * 1000;

interface KeptCopy {
  savedAt: number;
  meals: WeekCopyMeal[];
  /** Saved when the copy started, and nothing was heard of it since. */
  unfinished?: boolean;
}

const listeners = new Set<() => void>();
// Storage blocked or full: remembered until the page is reloaded. `null` = removed.
const unsaved = new Map<string, string | null>();

function subscribe(onChange: () => void) {
  removeOldCopies();
  listeners.add(onChange);
  // Another tab may have closed the list.
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

function readRaw(key: string): string | null {
  const kept = unsaved.get(key);
  if (kept !== undefined) return kept;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** What the calendar compares and shows of a meal; the storage can hold anything. */
function isCopyMeal(value: unknown): value is WeekCopyMeal {
  const meal = value as Partial<WeekCopyMeal> | null;
  return (
    [meal?.id, meal?.date, meal?.mealSlotId, meal?.slotName, meal?.recipeId].every(
      (field) => typeof field === 'string',
    ) && typeof meal?.copied === 'boolean'
  );
}

function parse(raw: string | null): KeptCopy | null {
  if (raw === null) return null;
  try {
    const kept = JSON.parse(raw) as Partial<KeptCopy> | null;
    return typeof kept?.savedAt === 'number' &&
      Array.isArray(kept.meals) &&
      kept.meals.every(isCopyMeal)
      ? { savedAt: kept.savedAt, meals: kept.meals, unfinished: kept.unfinished === true }
      : null;
  } catch {
    return null;
  }
}

/** Of every user of this browser: the one who left a list behind may never come back. */
function removeOldCopies() {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(PREFIX)) continue;
      const kept = parse(window.localStorage.getItem(key));
      if (!kept || Date.now() - kept.savedAt > MAX_AGE_MS) window.localStorage.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing was saved.
  }
}

function save(key: string, meals: WeekCopyMeal[], unfinished: boolean) {
  // Without a missing meal there is nothing left to name.
  const raw = meals.some((meal) => !meal.copied)
    ? JSON.stringify({ savedAt: Date.now(), meals, unfinished } satisfies KeptCopy)
    : null;
  unsaved.delete(key);
  try {
    if (raw === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, raw);
  } catch {
    unsaved.set(key, raw);
  }
  listeners.forEach((notify) => {
    notify();
  });
}

/**
 * The meals of a week copy that missed some, kept on this device per user, week and person until
 * none is missing. Not component state: a copy can end after its page was left, or be cut off by a
 * reload. None while a copy into that week runs: which meals it misses is not known yet.
 * After `settledAt`, a week that is still empty means that nothing was copied.
 */
export function useWeekCopy(
  weekFrom: string,
  personId: string | undefined,
): [
  meals: WeekCopyMeal[],
  keep: (meals: WeekCopyMeal[], unfinished?: boolean) => void,
  settledAt: number,
] {
  const subject = useAuth().user?.profile.sub ?? '';
  const key = `${PREFIX}${subject}:${weekFrom}:${personId ?? 'me'}`;
  const kept = parse(useSyncExternalStore(subscribe, () => readRaw(key)));

  const copying = useIsMutating({ mutationKey: weekCopyKey(weekFrom, personId) }) > 0;

  return [
    copying ? [] : (kept?.meals ?? []),
    (meals, unfinished = false) => {
      save(key, meals, unfinished);
    },
    (kept?.savedAt ?? 0) + (kept?.unfinished ? UNFINISHED_MS : 0),
  ];
}
