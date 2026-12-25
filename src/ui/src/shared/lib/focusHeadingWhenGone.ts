/**
 * A `ref` for a button that goes away once it has worked, such as Retry. If the focus was on it, the heading of its section takes the focus instead of losing it.
 */
export function focusHeadingWhenGone(element: HTMLElement | null) {
  return () => {
    // React runs this before it takes the element out of the page.
    if (!element?.contains(document.activeElement)) return;
    const dialog = element.closest('[role="dialog"]');
    const around: HTMLElement[] = [];
    for (let el = element.parentElement; el; el = el.parentElement) around.push(el);

    // After the commit: what loaded may bring its own heading, or take the focus itself.
    queueMicrotask(() => {
      if (document.activeElement !== document.body) return;
      // A closed dialog gives the focus back to what opened it.
      if (dialog && !dialog.isConnected) return;
      const heading = around
        .filter((el) => el.isConnected)
        .map((el) => el.querySelector<HTMLElement>('h1, h2, h3'))
        .find((el) => el !== null);
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus();
    });
  };
}
