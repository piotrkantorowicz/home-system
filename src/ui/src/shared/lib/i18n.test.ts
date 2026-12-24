import { describe, expect, it } from 'vitest';

const locales = import.meta.glob<Record<string, unknown>>(
  ['../locales/*.json', '../../modules/*/locales/*.json'],
  { eager: true, import: 'default' },
);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

const leafKeys = (content: Record<string, unknown>, prefix = ''): string[] =>
  Object.entries(content).flatMap(([key, value]) =>
    isObject(value) ? leafKeys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

const POLISH_ONLY_PLURAL = /_(few|many)$/;

const englishFiles = Object.keys(locales).filter((file) => file.endsWith('/en.json'));

const keysOf = (file: string) => new Set(leafKeys(locales[file] ?? {}));

describe('module locales', () => {
  // initI18n deep-merges every module into the default namespace; a key that is a string in
  // one file and an object in another silently wipes the other module's labels (#603).
  it('never use one top-level key as both a string and a nested object', () => {
    const shapes = new Map<string, Map<boolean, string>>();
    for (const [file, content] of Object.entries(locales)) {
      for (const [key, value] of Object.entries(content)) {
        const byShape = shapes.get(key) ?? new Map<boolean, string>();
        byShape.set(isObject(value), file);
        shapes.set(key, byShape);
      }
    }
    const clashes = [...shapes]
      .filter(([, byShape]) => byShape.size > 1)
      .map(([key, byShape]) => `${key}: ${[...byShape.values()].join(' vs ')}`);
    expect(clashes).toEqual([]);
  });

  it('finds the locale files', () => {
    expect(englishFiles).not.toHaveLength(0);
  });

  it.each(englishFiles)('has the same keys in both languages: %s', (file) => {
    const english = keysOf(file);
    const polish = keysOf(file.replace(/en\.json$/, 'pl.json'));

    // Polish has plural forms that English lacks; they are fine next to an English plural.
    const isExtraPlural = (key: string) =>
      POLISH_ONLY_PLURAL.test(key) && english.has(key.replace(POLISH_ONLY_PLURAL, '_other'));

    expect({
      missingInPolish: [...english].filter((key) => !polish.has(key)),
      missingInEnglish: [...polish].filter((key) => !english.has(key) && !isExtraPlural(key)),
    }).toEqual({ missingInPolish: [], missingInEnglish: [] });
  });

  // Without these forms i18next shows the Polish `_other` text, which is wrong grammar.
  it.each(englishFiles)('has every Polish plural form: %s', (file) => {
    const english = keysOf(file);
    const polish = keysOf(file.replace(/en\.json$/, 'pl.json'));

    // `_other` alone is not a plural: `gender_other` is a label.
    const plurals = [...english]
      .filter((key) => key.endsWith('_one'))
      .map((key) => key.replace(/_one$/, ''))
      .filter((stem) => english.has(`${stem}_other`));

    const missing = plurals
      .flatMap((stem) => [`${stem}_few`, `${stem}_many`])
      .filter((key) => !polish.has(key));

    expect(missing).toEqual([]);
  });
});
