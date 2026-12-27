import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.tsx') && !entry.name.includes('.test.') ? [path] : [];
  });
}

const lines = sourceFiles(__dirname).flatMap((path) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .map((text) => ({ file: relative(__dirname, path), text })),
);

/** The control's own ring, not one it draws for something inside or next to it. */
const OWN_RING = /(?<![\w-])focus(-visible)?:ring-\d/;
const NO_OUTLINE = /(?<![\w-])outline-none/;

// Files where something without a ring of its own turns the outline off, and what shows the focus.
const RING_ELSEWHERE: Record<string, string> = {
  'modules/diet-planner/components/recipes/RecipeCard.tsx': 'the card',
  'modules/diet-planner/pages/products/ProductList.tsx': 'the row, and the search frame',
  'modules/diet-planner/pages/recipes/RecipeList.tsx': 'the search frame',
  'shared/components/layout/CommandPalette.tsx': 'the search frame',
  'shared/components/ui/Calendar.tsx': 'the frame around the month and year lists',
  'shared/components/ui/Popover.tsx': 'nothing: the panel is no control',
};

// jsdom does not apply the stylesheet, so this reads the rules and the class names themselves.
describe('focus ring', () => {
  it('keeps the global outline in the base layer, where `outline-none` can turn it off', () => {
    const base = css.slice(
      css.indexOf('@layer base {'),
      css.indexOf('\n}', css.indexOf('@layer base {')),
    );

    expect(base).toContain('*:focus-visible {');
    expect(css.split('*:focus-visible {')).toHaveLength(2);
  });

  it('draws no ring around the main area, after the global rule', () => {
    const exception = css.search(/main:focus-visible \{\s*outline: none;\s*\}/);

    expect(exception).toBeGreaterThan(css.indexOf('*:focus-visible {'));
  });

  it('leaves no control without a ring', () => {
    const bare = lines.filter(
      ({ text }) =>
        NO_OUTLINE.test(text.replaceAll(/focus[\w-]*:(?=outline)/g, '')) && !OWN_RING.test(text),
    );

    expect(bare.map(({ file }) => file).filter((file) => !(file in RING_ELSEWHERE))).toEqual([]);
  });

  it('gives no control two rings', () => {
    const double = lines.filter(
      ({ text }) => OWN_RING.test(text) && !text.includes('outline-none'),
    );

    expect(double).toEqual([]);
  });
});
