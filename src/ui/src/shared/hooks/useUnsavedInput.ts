import { pageUnsaved } from '@shared/lib/leaveGuard';
import { createContext, use, useEffect, useId } from 'react';

/** The unsaved forms of the dialog around a component; `null` = part of the page. */
export const UnsavedScopeContext = createContext<Set<string> | null>(null);

const warnBeforeUnload = (event: BeforeUnloadEvent) => {
  event.preventDefault();
};

/** Marks `scope` as holding unsaved input for as long as `unsaved` is true. */
export function useUnsavedIn(scope: Set<string>, unsaved: boolean) {
  const id = useId();
  useEffect(() => {
    if (!unsaved) return;
    scope.add(id);
    // Only while there is something to lose: the listener can keep a page out of the back/forward cache.
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => {
      scope.delete(id);
      window.removeEventListener('beforeunload', warnBeforeUnload);
    };
  }, [id, scope, unsaved]);
}

/**
 * Asks before the form around the caller is left with unsaved input. Inside a dialog it guards the dialog, otherwise
 * the page. A component that renders the `Dialog` itself passes `unsaved` to it instead.
 *
 * Pass false while a save runs. A save that leaves the page calls `forgetUnsavedInput` before it navigates.
 */
export function useUnsavedInput(unsaved: boolean) {
  useUnsavedIn(use(UnsavedScopeContext) ?? pageUnsaved, unsaved);
}
