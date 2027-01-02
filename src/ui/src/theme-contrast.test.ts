import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { CATEGORY_COLOURS } from '@modules/budget/lib/categories';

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

// Series fills stand side by side in stacked bars, legends and share bars, where colour is what tells
// them apart. Distances are OKLab ΔE × 100, as seen with normal vision and with each kind of colour
// blindness (Machado 2009, full severity).
const VISION = {
  normal: null,
  protan: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deutan: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritan: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
} satisfies Record<string, number[] | null>;

function oklab(color: Rgb, matrix: number[] | null): Rgb {
  let [r, g, b] = color.map(linear) as Rgb;
  if (matrix) {
    const [a = 0, c = 0, d = 0, e = 0, f = 0, h = 0, i = 0, j = 0, k = 0] = matrix;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    [r, g, b] = [
      clamp(a * r + c * g + d * b),
      clamp(e * r + f * g + h * b),
      clamp(i * r + j * g + k * b),
    ];
  }
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const distance = (a: Rgb, b: Rgb, matrix: number[] | null) => {
  const [x, y] = [oklab(a, matrix), oklab(b, matrix)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

// [one, other, least distance with normal vision, least with colour blindness]. Any two of the three
// series and "Other" can touch, because a month leaves out envelopes without spending. `highlight` is
// checked as the third payer share only: today's bar stands beside `series-1`, a pair that is not
// checked, because today does not rely on colour alone (a thicker border and a bold label). `series-4`
// marks a day without a value, told by its height.
const APART: [string, string, number, number][] = [
  ['series-1', 'series-2', 15, 10],
  ['series-1', 'series-3', 15, 10],
  ['series-2', 'series-3', 15, 10],
  ['series-1', 'muted-foreground/40', 12, 8],
  ['series-2', 'muted-foreground/40', 12, 8],
  ['series-3', 'muted-foreground/40', 12, 8],
  ['series-2', 'highlight', 12, 8],
  ['series-3', 'highlight', 12, 8],
  // The share bar of net worth by kind puts IKE (`series-2`) and IKZE (`series-3`) beside these
  // fills: any two can touch, because a kind without money is left out.
  ...['series-2', 'series-3'].flatMap((series) =>
    ['primary', 'carbs', 'fat', 'water', 'muted-foreground'].map(
      (kind): [string, string, number, number] => [series, kind, 10, 6],
    ),
  ),
];

function tooClose(color: (name: string) => string) {
  return APART.flatMap(([one, other, normal, blind]) =>
    Object.entries(VISION).flatMap(([vision, matrix]) => {
      const found = distance(surface(color, one), surface(color, other), matrix);
      return found < (matrix ? blind : normal)
        ? [`${one} and ${other} (${vision}): ${found.toFixed(1)}`]
        : [];
    }),
  );
}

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

// A category's icon stands on its own colour, dimmed, and the same colour fills its bar on the overview.
const CATEGORY_PAIRS = Object.values(CATEGORY_COLOURS).flatMap(({ tile, fill }) => {
  const token = (prefix: string, classes: string) =>
    classes
      .split(' ')
      .find((c) => c.startsWith(prefix))
      ?.slice(prefix.length) ?? '';
  return [
    [token('bg-', fill), 'card'],
    [token('text-', tile), token('bg-', tile)],
  ] satisfies [string, string][];
});

describe('theme contrast (WCAG AA)', () => {
  it('reads the same category colours from @theme as from :root', () => {
    for (const colour of Object.keys(CATEGORY_COLOURS)) {
      const name = `--color-category-${colour}`;
      expect(block('@theme')[name]).toBe(block(':root')[name]);
    }
  });

  it('reads the same series colours from @theme as from :root', () => {
    for (const n of [1, 2, 3, 4]) {
      const name = `--color-series-${String(n)}`;
      expect(block('@theme')[name]).toBe(block(':root')[name]);
    }
  });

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
      it(`keeps every category colour readable in ${theme} × ${palette}`, () => {
        const color = tokens(theme, palette);
        expect(failures(color, CATEGORY_PAIRS, 4.5)).toEqual([]);
        expect(
          failures(
            color,
            Object.keys(CATEGORY_COLOURS).map((c) => [`category-${c}`, 'track']),
            3,
          ),
        ).toEqual([]);
      });

  for (const theme of THEMES)
    for (const palette of PALETTES)
      it(`keeps the series colours apart in ${theme} × ${palette}`, () => {
        expect(tooClose(tokens(theme, palette))).toEqual([]);
      });

  for (const theme of THEMES)
    for (const palette of PALETTES)
      it(`shows the edge of every control at 3:1 in ${theme} × ${palette}`, () => {
        expect(failures(tokens(theme, palette), EDGES, 3)).toEqual([]);
      });
});
