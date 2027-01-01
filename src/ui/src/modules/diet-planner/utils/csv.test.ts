import { describe, expect, it } from 'vitest';

import { csvCell, csvText } from './csv';

describe('csvText', () => {
  it.each([
    ['=1+1', "'=1+1"],
    ['+48 milk', "'+48 milk"],
    ['-milk', "'-milk"],
    ['@home', "'@home"],
    ['\tmilk', "'\tmilk"],
    ['\rmilk', '"\'\rmilk"'],
    ['\nmilk', '"\'\nmilk"'],
    ['=SUM(1,2)', '"\'=SUM(1,2)"'],
  ])('keeps %j as text', (name, cell) => {
    expect(csvText(name)).toBe(cell);
  });

  it.each(['Milk 3.2%', 'Żółty ser', 'Semi-skimmed', "'quoted'", ''])(
    'leaves %j as it is',
    (name) => {
      expect(csvText(name)).toBe(name);
    },
  );
});

describe('csvCell', () => {
  it('quotes separators and quotes', () => {
    expect(csvCell('Milk, 2 "big"')).toBe('"Milk, 2 ""big"""');
  });

  it('leaves amounts as they are', () => {
    expect(csvCell('1.5')).toBe('1.5');
    expect(csvCell('1,5')).toBe('"1,5"');
  });
});
