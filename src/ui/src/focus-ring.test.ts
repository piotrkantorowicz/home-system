import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const stylesheet = readFileSync(resolve(__dirname, 'index.css'), 'utf8');
const forcedColors = /@media \(forced-colors: active\) \{[\s\S]*?\n\}/.exec(stylesheet)?.[0] ?? '';
const css = stylesheet.replace(forcedColors, '');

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

  it('keeps an outline outside the layers in forced colours, where no ring is drawn', () => {
    expect(forcedColors).toMatch(/^ {2}\*:focus-visible \{\s*outline: 2px solid Highlight;/m);
    expect(forcedColors).toMatch(/main:focus-visible \{\s*outline: none;/);
  });

  it('outlines the label of a visually hidden input, and the field of a transparent file input, in forced colours', () => {
    expect(forcedColors).toMatch(
      /label:has\(> input\.sr-only:focus-visible\),\s*input\.sr-only:focus-visible \+ label,\s*:has\(> input\[type='file'\]\.opacity-0:focus-visible\) \{\s*outline: 2px solid Highlight;/,
    );
  });

  it('keeps every visually hidden input directly in or before its label, where that rule finds it', () => {
    const inputs = sourceFiles(__dirname).flatMap((path) =>
      [
        ...readFileSync(path, 'utf8').matchAll(/<input\b(?:=>|[^>])*?className="[^"]*\bsr-only\b/g),
      ].map((match) => ({
        file: relative(__dirname, path),
        before: match.input.slice(0, match.index),
        after: match.input.slice(match.index),
      })),
    );
    const outside = inputs.filter(
      ({ before, after }) =>
        !/<label\b(?:=>|[^>])*>\s*$/.test(before) &&
        !/^<input\b(?:=>|[^>])*\/>\s*(<Button\s+asChild\b(?:=>|[^>])*>\s*)?<label\b/.test(after),
    );

    expect(inputs).toHaveLength(7);
    expect(outside.map(({ file }) => file)).toEqual([]);
  });

  it('has no `none` shadow, which would stop the ring next to it from being drawn', () => {
    expect(stylesheet).toMatch(/--shadow-sm:/);
    expect(stylesheet).not.toMatch(/--shadow[\w-]*:\s*none/);
  });

  it('draws the ring of a card or row only for its link, not for the menu button in it', () => {
    const frames = lines.filter(
      ({ file, text }) =>
        /(RecipeCard|ProductList)\.tsx$/.test(file) &&
        text.includes('has-[a:focus-visible]:ring-2'),
    );
    const around = lines.filter(
      ({ text }) => /\brelative\b/.test(text) && text.includes('focus-within:ring-'),
    );

    expect(frames).toHaveLength(3);
    expect(around.map(({ file }) => file)).toEqual(['shared/components/ui/Calendar.tsx']);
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
