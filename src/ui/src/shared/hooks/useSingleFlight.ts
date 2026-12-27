import { useRef } from 'react';

/**
 * Runs one save at a time: a call while the previous one is still going does nothing. A disabled
 * button is not enough, because it is only disabled at the next render, after a fast second click.
 */
export function useSingleFlight() {
  const inFlight = useRef(false);
  return async (action: () => Promise<unknown>): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    // Inside a promise, an action that throws at once gives the lock back too.
    await new Promise((resolve) => {
      resolve(action());
    }).finally(() => {
      inFlight.current = false;
    });
  };
}
