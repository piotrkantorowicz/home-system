import { useSyncExternalStore } from 'react';

/**
 * A tick with the amount it covers and what was already eaten when it was made. Older versions saved the amount
 * alone, or `true`. `false` is an untick.
 */
type LocalCheck = boolean | number | { amount: number; eatenAmount: number };
type LocalChecks = Record<string, LocalCheck>;

export const toCheck = (kept: LocalCheck) =>
  typeof kept === 'object'
    ? { isChecked: true, ...kept }
    : { isChecked: kept !== false, amount: typeof kept === 'number' ? kept : undefined };

const PREFIX = 'home-system-shopping-local:';

/** Check-offs that did not reach the shared API, kept on this device per household and date range. */
export const localChecksKey = (householdId: string, from: string, to: string) =>
  `${PREFIX}${householdId}:${from}:${to}`;

export const rowKey = (productId: string, unit: string) => `${productId}|${unit}`;

const listeners = new Set<() => void>();
// Storage blocked or full: remembered until the page is reloaded.
const unsaved = new Map<string, string>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // Another tab may have sent them.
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

function parse(raw: string | null): LocalChecks {
  try {
    return raw ? (JSON.parse(raw) as LocalChecks) : {};
  } catch {
    return {};
  }
}

function update(key: string, fn: (c: LocalChecks) => LocalChecks) {
  const next = fn(parse(readRaw(key)));
  const empty = Object.keys(next).length === 0;
  unsaved.delete(key);
  try {
    if (empty) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    unsaved.set(key, JSON.stringify(next));
  }
  listeners.forEach((notify) => {
    notify();
  });
}

const without = (checks: LocalChecks, row: string) =>
  Object.fromEntries(Object.entries(checks).filter(([k]) => k !== row));

export interface KeptCheck {
  key: string;
  row: string;
  from: string;
  to: string;
  productId: string;
  unit: string;
  kept: LocalCheck;
}

/** Everything of one household that still has to be sent, whatever range it was ticked in. */
export function listKeptChecks(householdId: string): KeptCheck[] {
  const prefix = `${PREFIX}${householdId}:`;
  const keys = new Set(unsaved.keys());
  try {
    Object.keys(window.localStorage).forEach((key) => keys.add(key));
  } catch {
    // Storage blocked: only what this page remembers.
  }
  return [...keys]
    .filter((key) => key.startsWith(prefix))
    .flatMap((key) => {
      const [from = '', to = ''] = key.slice(prefix.length).split(':');
      return Object.entries(parse(readRaw(key))).map(([row, kept]) => {
        const [productId = '', unit = ''] = row.split('|');
        return { key, row, from, to, productId, unit, kept };
      });
    });
}

/** Forgets a check that was sent, unless the row was ticked again in the meantime. */
export function forgetKeptCheck({ key, row, kept }: KeptCheck) {
  update(key, (checks) =>
    // Read from storage anew each time, so equal ticks are different objects.
    JSON.stringify(checks[row]) === JSON.stringify(kept) ? without(checks, row) : checks,
  );
}

export function useLocalShoppingChecks(householdId: string, from: string, to: string) {
  const key = localChecksKey(householdId, from, to);
  const checks = parse(useSyncExternalStore(subscribe, () => readRaw(key)));

  return {
    checks,
    set: (productId: string, unit: string, kept: LocalCheck) => {
      update(key, (c) => ({ ...c, [rowKey(productId, unit)]: kept }));
    },
    clear: (productId: string, unit: string) => {
      update(key, (c) => without(c, rowKey(productId, unit)));
    },
    clearAll: () => {
      update(key, () => ({}));
    },
  };
}
