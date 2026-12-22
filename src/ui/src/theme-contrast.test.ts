import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8');

// WCAG AA contrast for text tokens in every theme × palette, read straight from index.css.
// ponytail: regex parse of index.css — handles hex/hsl and var() chains only; extend if tokens move to oklch/color-mix.

const PALETTES = ['lime', 'lilac', 'peach', 'ocean'] as const;
const THEMES = ['light', 'dark'] as const;

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Missing block: ${selector}`);
  const body = css.slice(start, css.indexOf('}', start));
  const vars: Record<string, string> = {};
  for (const [, name = '', value = ''] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))
    vars[name] = value.trim();
  return vars;
}

function tokens(theme: (typeof THEMES)[number], palette: (typeof PALETTES)[number]) {
  const vars = { ...block(':root') };
  if (theme === 'dark') Object.assign(vars, block('.dark'));
  if (palette !== 'lime')
    Object.assign(
      vars,
      block(
        theme === 'dark'
          ? `.dark[data-palette='${palette}']`
          : `[data-palette='${palette}']:not(.dark)`,
      ),
    );
  const expand = (value: string): string =>
    value.replace(/var\((--[\w-]+)\)/g, (_match: string, name: string) => expand(vars[name] ?? ''));
  return (name: string) => expand(vars[`--color-${name}`] ?? '');
}

type Rgb = [number, number, number];

function rgb(color: string): Rgb {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (hex) {
    const [, r = '', g = '', b = ''] = hex;
    return [parseInt(r, 16), parseInt(g, 16), parseInt(b, 16)];
  }
  const hsl = /^hsl\(([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\)$/.exec(color);
  if (!hsl) throw new Error(`Unparsed colour: "${color}"`);
  const [h, s, l] = [Number(hsl[1]), Number(hsl[2]) / 100, Number(hsl[3]) / 100];
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

function linear(channel: number) {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(color: string) {
  const [r, g, b] = rgb(color);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: string, b: string) {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// [text, surface]: every pairing the restyled screens put text on.
const PAIRS: [string, string][] = [
  ['foreground', 'background'],
  ['foreground', 'card'],
  ['foreground', 'tint'],
  ['text-2', 'card'],
  ['text-2', 'background'],
  ['muted-foreground', 'card'],
  ['muted-foreground', 'background'],
  ['primary', 'card'],
  ['primary', 'background'],
  ['primary-foreground', 'primary'],
  ['highlight-ink', 'highlight'],
  ['highlight-ink', 'highlight-strong'],
  ['highlight-ink', 'series-2'],
  ['highlight-ink', 'series-3'],
  ['destructive', 'card'],
  ['destructive-foreground', 'destructive'],
  ['over', 'over-soft'],
  ['good', 'good-soft'],
  ['warning', 'warning-soft'],
  ['muted-foreground', 'secondary'],
  ['highlight-ink', 'water'],
];

describe('theme contrast (WCAG AA 4.5:1)', () => {
  it('measures black on white as 21:1', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
  });

  for (const theme of THEMES)
    for (const palette of PALETTES)
      it(`passes every text pairing in ${theme} × ${palette}`, () => {
        const color = tokens(theme, palette);
        const failures = PAIRS.map(([text, surface]) => ({
          pair: `${text} on ${surface}`,
          ratio: Math.round(contrast(color(text), color(surface)) * 100) / 100,
        })).filter((r) => r.ratio < 4.5);
        expect(failures).toEqual([]);
      });
});
