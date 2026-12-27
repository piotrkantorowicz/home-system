import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8');

// WCAG AA contrast for text and control edges in every theme × palette, read straight from index.css.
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

function luminance([r, g, b]: Rgb) {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: Rgb, b: Rgb) {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** `water/45` = the water token at 45% opacity over the card, as Tailwind's `/45` renders it. */
function surface(color: (name: string) => string, spec: string): Rgb {
  const [name = '', percent] = spec.split('/');
  const top = rgb(color(name));
  if (percent === undefined) return top;
  const alpha = Number(percent) / 100;
  const [br, bg, bb] = rgb(color('card'));
  const blend = (t: number, b: number) => t * alpha + b * (1 - alpha);
  return [blend(top[0], br), blend(top[1], bg), blend(top[2], bb)];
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
  ['foreground', 'water/45'],
  ['good', 'card'],
  ['warning', 'card'],
  ['over', 'card'],
];

// [edge, surface]: WCAG 1.4.11 asks 3:1 of what shows where a control is. `input` draws the frame of
// a field and the track of a switch that is off.
const EDGES: [string, string][] = [
  ['input', 'card'],
  ['input', 'popover'],
  ['input', 'background'],
  ['input', 'secondary'],
  ['input', 'muted'],
];

// Macro tokens are fills only: in light they are under 4.5:1 as text on a card.
// Inline `var(--color-…)` is banned too: a style prop can put the colour on text (as Banner did).
const MACRO_TEXT =
  /\btext-(protein|carbs|fat|fiber|water)\b|--color-(protein|carbs|fat|fiber|water)\b/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
  });
}

function failures(color: (name: string) => string, pairs: [string, string][], minimum: number) {
  return pairs
    .map(([top, on]) => ({
      pair: `${top} on ${on}`,
      ratio: contrast(rgb(color(top)), surface(color, on)),
    }))
    .filter((r) => r.ratio < minimum);
}

describe('theme contrast (WCAG AA)', () => {
  it('measures black on white as 21:1', () => {
    expect(contrast(rgb('#000000'), rgb('#ffffff'))).toBeCloseTo(21);
  });

  it('never uses a macro token as a text colour', () => {
    const offenders = sourceFiles(__dirname).filter((file) =>
      MACRO_TEXT.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  for (const theme of THEMES)
    for (const palette of PALETTES)
      it(`passes every text pairing in ${theme} × ${palette}`, () => {
        expect(failures(tokens(theme, palette), PAIRS, 4.5)).toEqual([]);
      });

  for (const theme of THEMES)
    for (const palette of PALETTES)
      it(`shows the edge of every control at 3:1 in ${theme} × ${palette}`, () => {
        expect(failures(tokens(theme, palette), EDGES, 3)).toEqual([]);
      });
});
