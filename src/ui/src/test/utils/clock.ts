import { vi } from 'vitest';

/**
 * Pins the time zone and the current instant, so that a test about the local day fails on any machine,
 * one that runs in UTC included. Only `Date` is faked. Undo with `restoreClock`.
 */
export function pinClock(instant: string, timeZone = 'Europe/Warsaw'): void {
  vi.stubEnv('TZ', timeZone);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instant));
}

export function restoreClock(): void {
  vi.useRealTimers();
  vi.unstubAllEnvs();
}
