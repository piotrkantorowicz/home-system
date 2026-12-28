import { pageUnsaved, warnBeforeUnload } from '@shared/lib/leaveGuard';
import { createContext, use, useEffect, useId } from 'react';

/** The unsaved forms of the dialog around a component; `null` = part of the page. */
export const UnsavedScopeContext = createContext<Set<string> | null>(null);

/** Closes the dialog around a component and asks nothing; `null` = part of the page. */
export const CloseWithoutAskingContext = createContext<(() => void) | null>(null);

/** For a button that closes its dialog although the form holds input, such as after "this is already recorded". */
export function useCloseWithoutAsking() {
  const close = use(CloseWithoutAskingContext);
  if (!close) throw new Error('useCloseWithoutAsking is used outside a Dialog');
  return close;
}

/** Marks `scope` as holding unsaved input for as long as `unsaved` is true. */
export function useUnsavedIn(scope: Set<string>, unsaved: boolean) {
  const id = useId();
  useEffect(() => {
    if (!unsaved) return;
    scope.add(id);
    const stopWarning = warnBeforeUnload();
    return () => {
      scope.delete(id);
      stopWarning();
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
