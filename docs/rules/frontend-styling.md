# Styling — Tailwind CSS v4

## Setup that exists

Tailwind v4 via `@tailwindcss/postcss` (`postcss.config.js`). **No `tailwind.config.js`**:
v4 is CSS-first. The tokens live in [`index.css`](../../src/ui/src/index.css). Read the names
there.

- Consume a token as `bg-primary`, `text-muted-foreground`, or in custom CSS as
  `var(--color-primary)`. Values are full colours (hex or `hsl(...)`), so **never**
  `hsl(var(--color-primary))`.
- Light values are in `@theme` and `:root`, dark values in `.dark`. `ThemeContext` sets the
  `dark` class on `<html>` and resolves the `system` preference.
- Palettes are `lime` (the default), `lilac`, `peach` and `ocean`, set as `data-palette` on
  `<html>`. A palette has a light block `[data-palette='x']:not(.dark)` and a dark block
  `.dark[data-palette='x']`. A token change goes into every block that defines it.

## Token map

| Use | Classes |
|---|---|
| Accent surface | `bg-tint text-foreground` |
| Track behind a bar or a meter | `bg-track` |
| Chart and share fills | `bg-series-1` to `bg-series-4` |
| Soft error box, its retry hover | `bg-destructive/7`, `hover:bg-destructive/12` |
| Over the goal | `bg-over`, on every screen (not the macro colour) |
| Small warning badge | `text-warning bg-warning-soft` |

Do not put `bg-series-1` on `bg-track` in the light theme: it is nearly invisible. Leave it
out of the fill cycle, or give each row a legend swatch.

## Fill-only tokens

`protein`, `carbs`, `fat`, `fiber` and `water` are fills, never text. Show the colour as a
`bg-<macro>` dot beside normal text, or as an icon stroke (`stroke-water`).

## Contrast

[`theme-contrast.test.ts`](../../src/ui/src/theme-contrast.test.ts) checks the listed text and
surface pairs at 4.5:1 in every theme and palette, control edges at 3:1, and fails on a macro token used as text.

- A new text colour on a new surface gets its pair in `PAIRS`.
- The frame of a field and the track of a switch that is off use `input`, which `EDGES` checks at
  3:1. `border` and `border-strong` are for cards, dividers and placeholders, and stay light.
- `series-1` to `series-3` must also be told apart, with normal and colour-blind vision: from each
  other and from the grey of "Other" (`muted-foreground/40`), and `series-2` and `series-3` from
  `highlight` and from the other fills of net worth by kind. `APART` in the same test holds the pairs and the distances. A palette separates them
  mainly by lightness; `highlight-ink` on `series-2` and `series-3` limits how dark they can be.
- A translucent fill is blended over what is behind it before it is measured. The test blends
  `water/45` over `card`.

## Component variants — `cva`

```tsx
const buttonVariants = cva(
  'inline-flex items-center justify-center rounded-lg font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: { default: 'bg-primary text-primary-foreground …', outline: '…', ghost: '…', destructive: '…' },
      size: { default: 'h-11 px-5', sm: 'h-9 px-3.5 text-sm', icon: 'size-10' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}
```

- Any component with more than one look uses `cva` + `cn()` (`@shared/lib/utils`, clsx + tailwind-merge).
- Callers pass `className` for layout (margins, grid placement) — never to restyle the
  component's own look. If a caller needs a new look, add a variant.

## Rules

**Do**
- Tokens for every colour, radius and shadow. `bg-card`, `rounded-lg`, `text-text-2`.
- Group classes logically; the Prettier plugin fixes the order.
- Mobile-first breakpoints: base → `sm:` → `md:` → `lg:` → `xl:`. The shell switches rail →
  bottom tab bar below `md`.
- `size-*` for square boxes, `gap-*` over margins between siblings, logical properties
  (`ps-`, `pe-`, `ms-`) where RTL could matter.

**Don't**
- `style={{}}` for anything a utility expresses. Inline style is acceptable only for values
  computed at runtime (chart geometry, progress widths, CSS variables from data).
- `!important` utilities (`!text-…`). Fix specificity or the variant.
- String-built class names (`text-${color}-500`) — Tailwind cannot see them. Map to full
  class strings.
- New arbitrary values (`rounded-[13px]`, `text-[13.5px]`). Use a token from `@theme` in `index.css`. For
  text these are `text-label`, `text-meta`, `text-body`, `text-section`, `text-title` and `text-display`; the `--text-<n>px`
  keys are legacy.
- CSS modules or styled-components. Global CSS is `index.css` only.

## Animation

- Transitions on state changes via utilities (`transition-all duration-200 ease-out`,
  `active:scale-[0.97]` is the sanctioned press feedback in `Button`).
- Keyframes go into `index.css` and are exposed through `@theme { --animate-*: … }`, used as
  `animate-fade-in`.
- No animation library. Radix handles enter/exit for dialogs, sheets, popovers via
  `data-[state=open]:` variants.
- Respect `motion-reduce:` — any non-trivial animation gets a `motion-reduce:transition-none`.

## Accessibility of styles

- Never remove `focus-visible:ring-*` from primitives.
- Colour is never the only signal — pair macro colours (`protein`, `carbs`, `fat`) with a label
  or icon.
- Minimum tap target 44 px on touch layouts (`h-11` default button, `size-10` icon minimum).
