import { fireEvent } from '@testing-library/react';

/** Clicks as Safari does: the focus goes to the nearest focusable ancestor, not to the button. */
export function clickAsSafari(button: HTMLElement) {
  const ancestor = document.body.firstElementChild;
  if (!(ancestor instanceof HTMLElement)) throw new Error('The page is not rendered');
  ancestor.tabIndex = -1;
  ancestor.focus();
  fireEvent.click(button);
}
