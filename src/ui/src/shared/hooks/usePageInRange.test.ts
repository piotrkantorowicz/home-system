import { pageFromAddress } from './usePageInRange';

describe('pageFromAddress', () => {
  it.each([null, '', '0', '-1', '1.5', 'abc'])('reads "%s" as page 1', (value) => {
    expect(pageFromAddress(value)).toBe(1);
  });

  it('keeps a page past the end, so that the list can go to its last one', () => {
    expect(pageFromAddress('99')).toBe(99);
  });

  it('caps a page too large for the API to count', () => {
    expect(pageFromAddress('99999999999')).toBe(999_999);
  });
});
