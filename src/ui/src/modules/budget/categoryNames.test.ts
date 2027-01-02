import en from './locales/en.json';
import pl from './locales/pl.json';

// The server refuses a category name that a built-in one already shows, so it keeps both languages itself.
const source = Object.values(
  import.meta.glob<string>(
    '../../../../Modules/Budget/Budget.Domain/ValueObjects/BuiltInCategories.cs',
    { eager: true, query: '?raw', import: 'default' },
  ),
).join('');

describe('built-in category names', () => {
  it('are the same on the server and in the interface', () => {
    const onServer = [...source.matchAll(/new\(ExpenseCategory\.(\w+), "([^"]+)", "([^"]+)"/g)].map(
      ([, code = '', english, polish]) => [code, { english, polish }],
    );

    expect(onServer.length).toBeGreaterThan(1);
    expect(Object.fromEntries(onServer)).toEqual(
      Object.fromEntries(
        Object.entries(en.categories).map(([code, english]) => [
          code,
          { english, polish: pl.categories[code as keyof typeof pl.categories] },
        ]),
      ),
    );
  });
});
