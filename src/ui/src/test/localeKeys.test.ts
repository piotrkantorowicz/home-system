import { describe, expect, it } from 'vitest';

const files = import.meta.glob<Record<string, unknown>>('../**/locales/{en,pl}.json', {
  eager: true,
  import: 'default',
});

function flatten(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    flatten(child, prefix ? `${prefix}.${key}` : key),
  );
}

const keys = (path: string) => new Set(flatten(files[path]));

/** Polish has more plural forms than English. Only a key with `_one` and `_other` is a plural. */
const polishKeys = (english: Set<string>) =>
  new Set(
    [...english].flatMap((key) => {
      const base = key.replace(/_(one|other)$/, '');
      const plural = english.has(`${base}_one`) && english.has(`${base}_other`);
      if (base === key || !plural) return [key];
      return ['one', 'few', 'many', 'other'].map((form) => `${base}_${form}`);
    }),
  );

const englishFiles = Object.keys(files).filter((path) => path.endsWith('/en.json'));

describe('locale keys', () => {
  it('finds the shared and the module locales', () => {
    expect(englishFiles).toContain('../shared/locales/en.json');
    expect(englishFiles).toContain('../modules/diet-planner/locales/en.json');
  });

  it.each(englishFiles)('%s has the same keys in Polish, with every plural form', (path) => {
    const expected = polishKeys(keys(path));
    const polish = keys(path.replace(/en\.json$/, 'pl.json'));

    expect([...expected].filter((k) => !polish.has(k))).toEqual([]);
    expect([...polish].filter((k) => !expected.has(k))).toEqual([]);
  });
});
