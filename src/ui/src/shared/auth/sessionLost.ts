import { useSyncExternalStore } from 'react';

// The API clients run outside React, so "the server no longer accepts us" lives here.
let lost = false;
const listeners = new Set<() => void>();

export function setSessionLost(value: boolean): void {
  lost = value;
  listeners.forEach((listener) => {
    listener();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSessionLost(): boolean {
  return useSyncExternalStore(subscribe, () => lost);
}
