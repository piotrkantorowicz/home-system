import { BUILT_IN_CATEGORIES, CATEGORY_COLOURS, CATEGORY_ICONS } from './lib/categories';
import en from './locales/en.json';
import pl from './locales/pl.json';

const sources = import.meta.glob<string>(
  [
    '../../../../Modules/Budget/Budget.Domain/ValueObjects/BuiltInCategories.cs',
    '../../../../Modules/Budget/Budget.Domain/ValueObjects/CategoryAppearance.cs',
  ],
  { eager: true, query: '?raw', import: 'default' },
);
const source = (file: string) =>
  Object.entries(sources).find(([path]) => path.endsWith(`/${file}`))?.[1] ?? '';

/** The quoted names between `name` and the end of its list. */
function listOnServer(name: string) {
  const text = source('CategoryAppearance.cs');
  const start = text.indexOf(`IReadOnlyList<string> ${name} `);
  const list = text.slice(start, text.indexOf('];', start));
  return [...list.matchAll(/"([^"]+)"/g)].map(([, value]) => value);
}

const onServer = [
  ...source('BuiltInCategories.cs').matchAll(
    /new\(ExpenseCategory\.(\w+), "([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)"/g,
  ),
].map(([, code = '', english, polish, icon, colour]) => ({ code, english, polish, icon, colour }));

describe('categories shared with the server', () => {
  // The server refuses a name that a built-in category already shows, so it keeps both languages itself.
  it('have the same built-in names', () => {
    expect(onServer.length).toBeGreaterThan(1);
    expect(onServer.map(({ code, english, polish }) => [code, english, polish])).toEqual(
      Object.entries(en.categories).map(([code, english]) => [
        code,
        english,
        pl.categories[code as keyof typeof pl.categories],
      ]),
    );
  });

  it('have the same built-in icons and colours', () => {
    expect(BUILT_IN_CATEGORIES.map(({ code, icon, colour }) => ({ code, icon, colour }))).toEqual(
      onServer.map(({ code, icon, colour }) => ({ code, icon, colour })),
    );
  });

  it.each([
    ['Icons', CATEGORY_ICONS, 'category_icons'],
    ['Colours', CATEGORY_COLOURS, 'category_colours'],
  ] as const)('have the same %s, each with a name in both languages', (list, shown, texts) => {
    const names = listOnServer(list);

    expect(names.length).toBeGreaterThan(1);
    expect(Object.keys(shown)).toEqual(names);
    expect(Object.keys(en[texts])).toEqual(names);
    expect(Object.keys(pl[texts])).toEqual(names);
  });
});
