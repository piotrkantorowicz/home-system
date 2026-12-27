import { describe, expect, it, vi } from 'vitest';

import { centerInScroller } from './centerInScroller';

function box(left: number, width: number) {
  const element = document.createElement('div');
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(left, 0, width, 20));
  return element;
}

describe('centerInScroller', () => {
  it('brings an item from beyond the right edge to the middle', () => {
    const scroller = box(10, 300);
    centerInScroller(scroller, box(400, 100));
    expect(scroller.scrollLeft).toBe(290);
  });

  it('counts from where the scroller already is', () => {
    const scroller = box(0, 300);
    scroller.scrollLeft = 200;
    centerInScroller(scroller, box(-50, 100));
    expect(scroller.scrollLeft).toBe(50);
  });
});
