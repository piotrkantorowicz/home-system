import { useEffect, useRef } from 'react';

/**
 * Tells a slow handler whether its page is still the one the user is on. Call the result when the
 * handler starts; it returns the check. The address is compared too, because a page stays mounted
 * while the next one is still loading.
 */
export function useStillOnPage() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return () => {
    const start = window.location.pathname;
    return () => mounted.current && window.location.pathname === start;
  };
}
