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

    // True once there is nothing left to do.
    const settle = () => {
      const focused = document.activeElement;
      if (focused !== document.body && !element.contains(focused)) return true;
      // Suspense hides the old page, button and heading, until the new one can be shown.
      if (element.isConnected) return false;
      // A closed dialog gives the focus back to what opened it.
      if (dialog && !dialog.isConnected) return true;
      const heading = around
        .filter((el) => el.isConnected)
        .map((el) => el.querySelector<HTMLElement>('h1, h2, h3'))
        .find((el) => el !== null);
      if (!heading) return false;
      heading.tabIndex = -1;
      heading.focus();
      return true;
    };
    // After the commit: what loaded may bring its own heading, or take the focus itself.
    queueMicrotask(() => {
      if (settle()) return;
      // The code of the page may still be loading: wait for its heading.
      const observer = new MutationObserver(() => {
        if (settle()) observer.disconnect();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
  };
}
