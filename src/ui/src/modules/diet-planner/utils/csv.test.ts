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
    [' =1+1', "' =1+1"],
    ['\u00a0=1+1', "'\u00a0=1+1"],
    ['\ufeff=1+1', "'\ufeff=1+1"],
    ['＝1+1', "'＝1+1"],
  ])('keeps %j as text', (name, cell) => {
    expect(csvText(name)).toBe(cell);
  });

  it.each(['Milk 3.2%', 'Żółty ser', 'Semi-skimmed', "'quoted'", ' milk', ''])(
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

  it('quotes a semicolon, which separates cells in some languages', () => {
    expect(csvCell('Milk;=1+1;x')).toBe('"Milk;=1+1;x"');
  });

  it('leaves amounts as they are', () => {
    expect(csvCell('1.5')).toBe('1.5');
    expect(csvCell('1,5')).toBe('"1,5"');
  });
});
