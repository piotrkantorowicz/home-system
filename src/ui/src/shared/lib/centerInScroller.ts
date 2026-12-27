/**
 * Scrolls `item` to the middle of its sideways scrolling `scroller`. Unlike `scrollIntoView`
 * it never moves the page.
 */
export function centerInScroller(scroller: HTMLElement, item: HTMLElement) {
  const outer = scroller.getBoundingClientRect();
  const inner = item.getBoundingClientRect();
  scroller.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
}
