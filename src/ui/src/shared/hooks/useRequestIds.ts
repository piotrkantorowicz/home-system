import { useRef } from 'react';

/**
 * `useRequestId` for a save that sends several requests: one idempotency key for each of them, kept
 * until it is forgotten. Forget a key once its request must not be recognised as a retry any more.
 */
export function useRequestIds() {
  const ids = useRef(new Map<string, string>());
  return {
    idFor(signature: string): string {
      const id = ids.current.get(signature) ?? crypto.randomUUID();
      ids.current.set(signature, id);
      return id;
    },
    forget(signature: string) {
      ids.current.delete(signature);
    },
    reset() {
      ids.current.clear();
    },
  };
}
