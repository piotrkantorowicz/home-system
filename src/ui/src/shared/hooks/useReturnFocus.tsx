import { useEffect, useRef, useState } from 'react';

import type * as React from 'react';

/**
 * The button clicked last. Safari does not focus it: the focus goes to its nearest focusable
 * ancestor, often the page's `<main>`, which is no opener and outlives the button.
 */
let clickedButton: Element | null = null;
document.addEventListener(
  'click',
  (event) => {
    clickedButton = event.target instanceof Element ? event.target.closest('button') : null;
  },
  { capture: true },
);
// A dialog opened from the keyboard was not opened by a button clicked earlier.
document.addEventListener(
  'keydown',
  () => {
    clickedButton = null;
  },
  { capture: true },
);

/** The element focus goes back to. A menu item is gone once its menu closes: use the menu's trigger. */
function openerOf(focused: Element | null): HTMLElement | null {
  if (clickedButton instanceof HTMLElement && focused?.contains(clickedButton)) {
    return clickedButton;
  }
  if (!(focused instanceof HTMLElement) || focused === document.body) return null;
  const menu = focused.closest('[role="menu"]');
  if (!menu) return focused;
  return document.getElementById(menu.getAttribute('aria-labelledby') ?? '') ?? focused;
}

/** Reads the focused element while the dialog's content renders, before focus moves into it. */
function RememberOpener({ onRemember }: { onRemember: (opener: HTMLElement | null) => void }) {
  const [opener] = useState(() => openerOf(document.activeElement));
  useEffect(() => {
    onRemember(opener);
  }, [onRemember, opener]);
  return null;
}

/**
 * Returns focus to whatever opened a Radix dialog. Radix does it only for its own `Trigger`; a
 * dialog opened by state has none, and Radix then leaves focus on the page body.
 *
 * `fallback` takes the focus when the opener is gone by then, because the dialog's own action removed it.
 *
 * Render `remember` inside the dialog's content and pass `returnFocus` to `onCloseAutoFocus`.
 */
export function useReturnFocus(
  onCloseAutoFocus?: (event: Event) => void,
  fallback?: React.RefObject<HTMLElement | null>,
) {
  const opener = useRef<HTMLElement | null>(null);

  function returnFocus(event: Event) {
    onCloseAutoFocus?.(event);
    // Content that is still in the page has not closed (React's development double mount).
    if (event.defaultPrevented || (event.target instanceof Node && event.target.isConnected))
      return;
    // A non-modal panel can close while the user is working elsewhere on the page.
    const focused = document.activeElement;
    if (focused && focused !== document.body) {
      event.preventDefault();
      return;
    }
    const target = opener.current?.isConnected ? opener.current : fallback?.current;
    if (!target) return;
    event.preventDefault();
    target.focus();
  }

  return {
    remember: (
      <RememberOpener
        onRemember={(element) => {
          opener.current = element;
        }}
      />
    ),
    returnFocus,
  };
}
