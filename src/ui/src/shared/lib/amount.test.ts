import { describe, expect, it } from 'vitest';

import { amountErrorKey, parseAmount } from './amount';
import { formatMoney } from './format';

describe('parseAmount', () => {
  it.each([
    // Everything that was accepted before, with the same value.
    ['12', '12'],
    ['12.5', '12.5'],
    ['12,50', '12.50'],
    [' 0.01 ', '0.01'],
    ['007', '007'],
    ['0', '0'],
    ['1234', '1234'],
    ['9999999999.99', '9999999999.99'],
    // Thousands separators.
    ['1 234,50', '1234.50'],
    ['1\u00a0234,50', '1234.50'],
    ['1\u202f234,50', '1234.50'],
    ['1\u2009234,50', '1234.50'],
    ['1 612.00', '1612.00'],
    ['1 234', '1234'],
    ['12 345 678,9', '12345678.9'],
    ['1.234,50', '1234.50'],
    ['1,234.50', '1234.50'],
    ['1.234,5', '1234.5'],
    ['1.234.567', '1234567'],
    ['1,234,567', '1234567'],
    ['1,234,567.89', '1234567.89'],
    ['\u00a01\u00a0234,50\u00a0', '1234.50'],
    ['\t2500\r\n', '2500'],
    ['9 999 999 999,99', '9999999999.99'],
  ])('reads %j as %s', (text, amount) => {
    expect(parseAmount(text)).toEqual({ amount });
  });

  it.each(['1.234', '1,234', '12.345', '123,456', '1 .234'])('calls %j ambiguous', (text) => {
    expect(parseAmount(text)).toEqual({ problem: 'ambiguous' });
  });

  it.each([
    // Wrong grouping.
    '12 34',
    '1 23',
    '1 234 56',
    '1234 567',
    '0 500',
    '5, 10',
    '12450 ,10',
    '1 234 , 50',
    '1.234, 50',
    '1  234',
    '2\t500',
    '2\n500',
    '2\r\n500',
    '2     500',
    '1\u2007234,50',
    '1.23.456',
    '12.34.567',
    '1,23,456.00',
    '1.234.50',
    '1,234,50',
    '1.234 567',
    '1 234.567,00',
    '1.234,567',
    // Not amounts.
    '',
    ' ',
    '-1',
    '\u22121',
    '+1',
    '1e3',
    '.5',
    '1.',
    'abc',
    '1,2,3',
    '0.123',
    '1234.567',
    '12.3456',
    '100 PLN',
    '00000000001',
  ])('refuses %j', (text) => {
    expect(parseAmount(text)).toEqual({ problem: 'invalid' });
  });

  it.each([
    '10000000000',
    '12345678901,50',
    '10 000 000 000',
    '10.000.000.000,00',
    '10,000,000,000.00',
  ])('calls %j too large', (text) => {
    expect(parseAmount(text)).toEqual({ problem: 'tooLarge' });
  });

  it.each(
    ['en', 'pl'].flatMap((lang) =>
      [true, false].flatMap((thinSpaceThousands) =>
        ['0.50', '612.00', '1612.00', '9999999999.99'].map((amount) => ({
          lang,
          thinSpaceThousands,
          amount,
        })),
      ),
    ),
  )('reads back what the app shows: %o', ({ amount, ...prefs }) => {
    expect(parseAmount(formatMoney(amount, prefs))).toEqual({ amount });
  });
});

describe('amountErrorKey', () => {
  it.each([
    ['1.234', 'amount_ambiguous'],
    ['10000000000', 'amount_too_large'],
    ['abc', 'fallback'],
    // A well-formed amount the caller refused for its own reason, such as zero.
    ['0', 'fallback'],
  ])('names the message for %s', (text, key) => {
    expect(amountErrorKey(text, 'fallback')).toBe(key);
  });
});
