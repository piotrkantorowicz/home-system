import { useSyncExternalStore } from 'react';

// The API clients run outside React, so "the server no longer accepts us" lives here.
let lost = false;
let dismissed = false;
const listeners = new Set<() => void>();

function publish(value: boolean): void {
  lost = value;
  listeners.forEach((listener) => {
    listener();
  });
}

/** `false` once there is a session again; `true` is ignored after the user closed the dialog. */
export function setSessionLost(value: boolean): void {
  if (value && dismissed) return;
  if (!value) dismissed = false;
  publish(value);
}

/** The user closed the dialog: background reads must not bring it back. */
export function dismissSessionLost(): void {
  dismissed = true;
  publish(false);
}

/** The user moved on while signed out: show the closed dialog once more. */
export function reopenSessionLost(): void {
  if (!dismissed) return;
  dismissed = false;
  publish(true);
}

/** The user is trying to do something: the next refusal is worth showing again. */
export function rearmSessionLost(): void {
  dismissed = false;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSessionLost(): boolean {
  return useSyncExternalStore(subscribe, () => lost);
}
