import { describe, expect, it } from 'vitest';

import { formatDate } from './format';
import { parseTypedDate } from './typedDate';

describe('parseTypedDate', () => {
  it.each([
    '22 Dec 2026',
    '22 december 2026',
    '22.12.2026',
    '22/12/2026',
    '22-12-2026',
    '2026-12-22',
  ])('reads %s in English', (text) => {
    expect(parseTypedDate(text, 'en')).toBe('2026-12-22');
  });

  it.each(['22 gru 2026', '22 grudnia 2026', '22 grudzień 2026', ' 22 . 12 . 2026 '])(
    'reads %s in Polish',
    (text) => {
      expect(parseTypedDate(text, 'pl')).toBe('2026-12-22');
    },
  );

  it('takes the day first', () => {
    expect(parseTypedDate('5/12/2026', 'en')).toBe('2026-12-05');
  });

  it.each(['en', 'pl'] as const)('reads back every month as the app writes it in %s', (lang) => {
    for (let month = 1; month <= 12; month++) {
      const iso = `2026-${String(month).padStart(2, '0')}-09`;
      expect(parseTypedDate(formatDate(iso, lang), lang)).toBe(iso);
    }
  });

  it.each(['', '22', '22.12', '22.12.26', '31.02.2026', '12/22/2026', '22 xyz 2026', '22 d 2026'])(
    'does not take "%s" for a date',
    (text) => {
      expect(parseTypedDate(text, 'en')).toBeNull();
    },
  );
});
