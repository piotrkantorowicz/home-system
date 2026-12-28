import { DiscardChangesDialog } from '@shared/components/ui';
import { hasUnsavedInput, onLayerOpen, topLayer } from '@shared/lib/leaveGuard';
import { useEffect, useEffectEvent, useState } from 'react';
import { NavigationType, useBlocker, useLocation, useNavigate } from 'react-router-dom';

/** The router numbers its history entries. At the first one, Back would leave the app. */
function isFirstEntry() {
  const state: unknown = window.history.state;
  return typeof state === 'object' && state !== null && 'idx' in state && state.idx === 0;
}

/**
 * Back closes the open dialog or sheet first, and leaving a page with unsaved input asks. Rendered once: a router
 * supports a single blocker.
 */
export function LeaveGuard() {
  const navigate = useNavigate();
  const location = useLocation();
  const [reason, setReason] = useState<'layer' | 'unsaved'>('unsaved');

  const blocker = useBlocker(({ currentLocation, nextLocation, historyAction }) => {
    if (historyAction === NavigationType.Pop && topLayer()) {
      setReason('layer');
      return true;
    }
    const leaves =
      currentLocation.pathname !== nextLocation.pathname ||
      currentLocation.search !== nextLocation.search ||
      currentLocation.hash !== nextLocation.hash;
    if (!leaves || !hasUnsavedInput()) return false;
    setReason('unsaved');
    return true;
  });

  useEffect(() => {
    if (blocker.state !== 'blocked' || reason !== 'layer') return;
    blocker.reset();
    topLayer()?.close();
  }, [blocker, reason]);

  // A blocker cannot stop Back from leaving the app, so an open dialog needs an entry of the app behind it.
  const keepAppBehind = useEffectEvent(() => {
    if (!isFirstEntry()) return;
    void navigate(location, { state: location.state as unknown });
  });
  useEffect(
    () =>
      onLayerOpen(() => {
        keepAppBehind();
      }),
    [],
  );

  if (blocker.state !== 'blocked' || reason !== 'unsaved') return null;
  return (
    <DiscardChangesDialog
      onKeep={() => {
        blocker.reset();
      }}
      onDiscard={() => {
        blocker.proceed();
      }}
    />
  );
}
