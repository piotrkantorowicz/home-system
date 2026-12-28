/**
 * One way to write every number, unit and date (redesign v3 spec §1.4).
 * Pure functions — pass the language and the user's preferences in; `useFormat()` binds them.
 *
 * Stored values stay canonical (kcal, kg, ml, decimal-string money). Unit preferences only
 * change what is *displayed*, and every converted value carries its unit label, so a value is
 * never silently relabelled.
 */

export type Lang = 'en' | 'pl' | (string & {});

export interface FormatPrefs {
  lang: Lang;
  thinSpaceThousands: boolean;
  energyUnit?: 'kcal' | 'kJ';
  weightUnit?: 'kg' | 'lb';
  volumeUnit?: 'ml' | 'L' | 'oz';
}

/** Shown for missing or non-finite input instead of "NaN" / "undefined". */
export const NO_VALUE = '–';

/**
 * The space between thousands: a narrow no-break space, so a number never wraps. Written as an
 * escape, because it looks like an ordinary space and an editor could swap the two unseen.
 */
const NNBSP = '\u202f';
/** Between an amount and its currency: a no-break space, so the currency never takes a line alone. */
const NBSP = '\u00a0';
const MINUS = '−';
const KJ_PER_KCAL = 4.184;
const LB_PER_KG = 2.2046226218;
export const ML_PER_FL_OZ = 29.5735;

// Newer ICU writes en-GB September as "Sept"; the spec (and older engines) use "Sep".
const sep3 = (text: string) => text.replace(/\bSept\b/, 'Sep');

const isPl = (lang: Lang) => lang.startsWith('pl');
const localeFor = (lang: Lang) => (isPl(lang) ? 'pl-PL' : 'en-GB');
const finite = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

function sepFor(prefs: FormatPrefs): string {
  return isPl(prefs.lang) || prefs.thinSpaceThousands ? NNBSP : ',';
}

function group(intDigits: string, prefs: FormatPrefs): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, sepFor(prefs));
}

/**
 * Grouping is done by hand: Intl's pl-PL leaves 4-digit numbers ungrouped ("4114,65"),
 * which would make columns inconsistent.
 */
function grouped(value: number, prefs: FormatPrefs, min: number, max: number): string {
  const parts = new Intl.NumberFormat(localeFor(prefs.lang), {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
    useGrouping: false,
  }).formatToParts(Math.abs(value));
  const int = parts
    .filter((p) => p.type === 'integer')
    .map((p) => p.value)
    .join('');
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '';
  const frac = parts
    .filter((p) => p.type === 'fraction')
    .map((p) => p.value)
    .join('');
  const nonZero = parts.some(
    (p) => (p.type === 'integer' || p.type === 'fraction') && /[1-9]/.test(p.value),
  );
  return (value < 0 && nonZero ? MINUS : '') + group(int, prefs) + (frac ? decimal + frac : '');
}

/** A figure without a unit of its own, such as a BMI or a percentage: 26.14 → "26.1" (pl: "26,1"). */
export function formatNumber(
  value: number | null | undefined,
  prefs: FormatPrefs,
  { min = 0, max = 0 }: { min?: number; max?: number } = {},
): string {
  return finite(value) ? grouped(value, prefs, min, max) : NO_VALUE;
}

/**
 * A change with its sign: `text` writes the amount without one. An amount that reads as zero gets no
 * sign, so a small change never shows as "−0".
 */
export function formatSigned(
  value: number | null | undefined,
  text: (amount: number) => string,
): string {
  if (!finite(value)) return NO_VALUE;
  const amount = text(Math.abs(value));
  if (!/[1-9]/.test(amount)) return amount;
  return `${value > 0 ? '+' : MINUS}${amount}`;
}

/**
 * A whole figure for where there is little room: written out below ten thousand, then shortened as
 * the language does it: 1234567 → "1.2m" (pl: "1,2 mln"). The case of the
 * English suffix is the engine's: older ICU writes "1.2M".
 */
export function formatCompact(value: number | null | undefined, prefs: FormatPrefs): string {
  if (!finite(value)) return NO_VALUE;
  if (Math.abs(Math.round(value)) < 10_000) return grouped(Math.round(value), prefs, 0, 0);
  const write = (maximumFractionDigits: number) =>
    new Intl.NumberFormat(localeFor(prefs.lang), {
      notation: 'compact',
      maximumFractionDigits,
    }).format(Math.abs(value));
  const tenths = write(1);
  // Three digits before the suffix take no decimal: "116,4 tys." is too wide for a chart on a phone.
  const short = /\d{3}/.test(tenths) ? write(0) : tenths;
  return `${value < 0 ? MINUS : ''}${short}`;
}

/** The two halves of `formatEnergy`, for a figure with its unit in smaller type. */
export function energyParts(
  kcal: number | null | undefined,
  prefs: FormatPrefs,
): { amount: string; unit: string } {
  const unit = prefs.energyUnit ?? 'kcal';
  if (!finite(kcal)) return { amount: NO_VALUE, unit };
  const value = Math.round(unit === 'kJ' ? kcal * KJ_PER_KCAL : kcal);
  return { amount: grouped(value, prefs, 0, 0), unit };
}

/** Energy in the preferred unit with its label: 2100 → "2 100 kcal" / "8 786 kJ". */
export function formatEnergy(kcal: number | null | undefined, prefs: FormatPrefs): string {
  if (!finite(kcal)) return NO_VALUE;
  const { amount, unit } = energyParts(kcal, prefs);
  return `${amount} ${unit}`;
}

/** Grams of a macro: one decimal only under 10. 46.0 → "46", 4.54 → "4.5", 0 → "0". */
export function formatGrams(g: number | null | undefined, prefs: FormatPrefs): string {
  if (!finite(g)) return NO_VALUE;
  if (g === 0) return '0';
  if (Math.abs(g) < 10) {
    const rounded = Math.round(g * 10) / 10;
    return grouped(rounded, prefs, Number.isInteger(rounded) ? 0 : 1, 1);
  }
  return grouped(Math.round(g), prefs, 0, 0);
}

/** Kilograms as a number in the preferred unit, for a chart axis or a form field. */
export function weightInUnit(kg: number, unit: FormatPrefs['weightUnit']): number {
  return unit === 'lb' ? kg * LB_PER_KG : kg;
}

/** The other way round. */
export function weightInKg(value: number, unit: FormatPrefs['weightUnit']): number {
  return unit === 'lb' ? value / LB_PER_KG : value;
}

/** Body weight in the preferred unit: 72.46 kg → "72.5 kg" / "159.7 lb". */
export function formatWeight(kg: number | null | undefined, prefs: FormatPrefs): string {
  if (!finite(kg)) return NO_VALUE;
  const unit = prefs.weightUnit ?? 'kg';
  return `${grouped(Math.round(weightInUnit(kg, unit) * 10) / 10, prefs, 0, 1)} ${unit}`;
}

/** A single drink amount in the preferred volume unit: 250 → "250 ml" / "0.25 L" / "8 oz". */
export function formatVolume(ml: number | null | undefined, prefs: FormatPrefs): string {
  if (!finite(ml)) return NO_VALUE;
  const asMl = `${grouped(Math.round(ml), prefs, 0, 0)} ml`;
  // A valid small intake must never read as zero: fall back to ml when the unit would round it away.
  if (prefs.volumeUnit === 'oz') {
    return ml > 0 && Math.round(ml / ML_PER_FL_OZ) === 0
      ? asMl
      : `${grouped(Math.round(ml / ML_PER_FL_OZ), prefs, 0, 0)} oz`;
  }
  if (prefs.volumeUnit === 'L') {
    return ml > 0 && Math.round(ml / 10) === 0
      ? asMl
      : `${grouped(Math.round(ml / 10) / 100, prefs, 0, 2)} L`;
  }
  return asMl;
}

/** Litres with one decimal: 1330 → "1.3". */
export function formatLitres(ml: number | null | undefined, prefs: FormatPrefs): string {
  if (!finite(ml)) return NO_VALUE;
  return grouped(Math.round(ml / 100) / 10, prefs, 1, 1);
}

/**
 * A daily water total in the unit `formatWaterProgress` uses: litres, or fluid ounces when those are
 * preferred. An amount that would round to zero stays in ml.
 */
export function waterParts(ml: number, prefs: FormatPrefs): { amount: string; unit: string } {
  const oz = prefs.volumeUnit === 'oz';
  const rounded = Math.round(ml / (oz ? ML_PER_FL_OZ : 100));
  if (ml > 0 && rounded === 0) return { amount: grouped(Math.round(ml), prefs, 0, 0), unit: 'ml' };
  return oz
    ? { amount: grouped(rounded, prefs, 0, 0), unit: 'oz' }
    : { amount: formatLitres(ml, prefs), unit: 'L' };
}

/** "1.3 of 2.5 L" — the one way water progress is written (fluid ounces when that is preferred). */
export function formatWaterProgress(
  ml: number | null | undefined,
  goalMl: number | null | undefined,
  prefs: FormatPrefs,
  ofWord = 'of',
): string {
  if (!finite(ml) || !finite(goalMl)) return NO_VALUE;
  const oz = prefs.volumeUnit === 'oz';
  // The water API accepts entries from 1 ml; if the progress would round to 0 in the display
  // unit, show both amounts in ml rather than hiding real intake.
  const hidden = ml > 0 && (oz ? Math.round(ml / ML_PER_FL_OZ) === 0 : Math.round(ml / 100) === 0);
  if (hidden) {
    const m = (v: number) => grouped(Math.round(v), prefs, 0, 0);
    return `${m(ml)} ${ofWord} ${m(goalMl)} ml`;
  }
  if (oz) {
    const o = (v: number) => grouped(Math.round(v / ML_PER_FL_OZ), prefs, 0, 0);
    return `${o(ml)} ${ofWord} ${o(goalMl)} oz`;
  }
  return `${formatLitres(ml, prefs)} ${ofWord} ${formatLitres(goalMl, prefs)} L`;
}

// ---- Money: decimal strings in, integer minor units for any arithmetic. Never floats. ----

/**
 * Parse an API decimal ("184.36", "-0.5") to integer minor units (cents), rounding half away
 * from zero at the third decimal. Returns null for anything that is not a plain decimal.
 * A JS number is accepted for convenience but only its 2-decimal rendering is trusted.
 */
export function toMinorUnits(amount: string | number | null | undefined): bigint | null {
  const text =
    typeof amount === 'number'
      ? Number.isFinite(amount)
        ? amount.toFixed(2)
        : ''
      : (amount ?? '').trim();
  const m = /^(-)?(\d+)(?:\.(\d*))?$/.exec(text);
  if (!m) return null;
  const [, neg, int = '0', frac = ''] = m;
  const digits = (frac + '000').slice(0, 3);
  let cents = BigInt(int) * 100n + BigInt(digits.slice(0, 2));
  if (digits.charCodeAt(2) >= 53) cents += 1n; // third digit >= 5
  return neg ? -cents : cents;
}

/** Exact overspend in minor units: 0 when at or under the limit. */
export function overspendMinor(spent: bigint, limit: bigint): bigint {
  return spent > limit ? spent - limit : 0n;
}

/** Format integer minor units: 411465n → "4 114.65" (pl: "4 114,65"). */
export function formatMinor(
  cents: bigint,
  prefs: FormatPrefs,
  opts: { currency?: string } = {},
): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const int = (abs / 100n).toString();
  const frac = (abs % 100n).toString().padStart(2, '0');
  const decimal = isPl(prefs.lang) ? ',' : '.';
  const text = `${neg && abs !== 0n ? MINUS : ''}${group(int, prefs)}${decimal}${frac}`;
  return opts.currency ? `${text}${NBSP}${opts.currency}` : text;
}

/**
 * Money from an API decimal string. The currency is shown once per section by the caller;
 * pass `currency` only for totals.
 */
export function formatMoney(
  amount: string | number | null | undefined,
  prefs: FormatPrefs,
  opts: { currency?: string } = {},
): string {
  const cents = toMinorUnits(amount);
  return cents === null ? NO_VALUE : formatMinor(cents, prefs, opts);
}

/** An API decimal as a person types it: "1234.50" → "1234,50" in Polish. For the text of an input. */
export function amountInput(amount: string, lang: Lang): string {
  return isPl(lang) ? amount.replace('.', ',') : amount;
}

// ---- Product units ----

export type ProductUnit = 'Gram' | 'Milliliter' | 'Piece' | (string & {});

/** Ingredient and shopping-list units arrive as "g" / "ml" / "piece"; product units as "Gram" etc. */
function canonicalUnit(unit: ProductUnit): ProductUnit {
  switch (String(unit).toLowerCase()) {
    case 'g':
      return 'Gram';
    case 'ml':
      return 'Milliliter';
    case 'piece':
    case 'pcs':
      return 'Piece';
    default:
      return unit;
  }
}

/** API unit enums → display units: g · ml · pcs (pl: szt.). */
export function unitLabel(unit: ProductUnit, count = 2, lang: Lang = 'en'): string {
  switch (canonicalUnit(unit)) {
    case 'Gram':
      return 'g';
    case 'Milliliter':
      return 'ml';
    case 'Piece':
      return isPl(lang) ? 'szt.' : count === 1 ? 'pc' : 'pcs';
    default:
      return String(unit).toLowerCase();
  }
}

/** Amount with a sensible unit: 1200 g → "1.2 kg", 1000 ml → "1 L", 8 Piece → "8 pcs". Fractions are kept. */
export function formatQuantity(
  amount: number | null | undefined,
  rawUnit: ProductUnit,
  prefs: FormatPrefs,
  /** Overrides how many decimals a unit below the kg / L switch keeps. */
  decimals?: number,
): string {
  if (!finite(amount)) return NO_VALUE;
  const parts = quantityParts(amount, rawUnit, prefs, decimals);
  return `${parts.amount} ${parts.unit}`;
}

/** The two halves of `formatQuantity`, for a table with a column for each. */
export function quantityParts(
  amount: number,
  rawUnit: ProductUnit,
  prefs: FormatPrefs,
  decimals?: number,
): { amount: string; unit: string } {
  const unit = canonicalUnit(rawUnit);
  if (unit === 'Gram' && Math.abs(amount) >= 1000)
    return { amount: grouped(amount / 1000, prefs, 0, 2), unit: 'kg' };
  if (unit === 'Milliliter' && Math.abs(amount) >= 1000)
    return { amount: grouped(amount / 1000, prefs, 0, 2), unit: 'L' };
  return {
    // One decimal would show less than 0.05 g or ml as 0.
    amount: grouped(
      amount,
      prefs,
      0,
      decimals ?? (unit === 'Piece' || Math.abs(amount) < 0.05 ? 2 : 1),
    ),
    unit: unitLabel(unit, amount, prefs.lang),
  };
}

/** A recorded amount as it was entered: stored decimals kept, no switch to kg or L. */
export function formatExactQuantity(
  amount: number,
  rawUnit: ProductUnit,
  prefs: FormatPrefs,
): string {
  if (!finite(amount)) return NO_VALUE;
  const unit = canonicalUnit(rawUnit);
  return `${grouped(amount, prefs, 0, 3)} ${unitLabel(unit, amount, prefs.lang)}`;
}

// ---- Dates ----

const DATE_ONLY = /^\d{4}-\d{2}(-\d{2})?$/;

/**
 * A date-only string (`YYYY-MM-DD`, or `YYYY-MM` for a month) is a local calendar day (no UTC
 * shift); anything else is an instant and is shown in the viewer's local time. Returns null when
 * it does not parse, or names a day that does not exist.
 */
export function toDate(value: Date | string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  let d: Date;
  if (value instanceof Date) d = value;
  else if (DATE_ONLY.test(value)) {
    const [y = 0, m = 1, day = 1] = value.split('-').map(Number);
    d = new Date(y, m - 1, day);
    if (d.getFullYear() !== y || d.getMonth() !== m - 1 || d.getDate() !== day) return null;
  } else d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type DateInput = Date | string | null | undefined;

function writeDate(value: DateInput, lang: Lang, options: Intl.DateTimeFormatOptions): string {
  const d = toDate(value);
  return d ? sep3(new Intl.DateTimeFormat(localeFor(lang), options).format(d)) : NO_VALUE;
}

/** "3 Oct 2026" (en) / "3 paź 2026" (pl). */
export function formatDate(day: DateInput, lang: Lang): string {
  return writeDate(day, lang, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "3 Oct" / "3 paź": where the year is clear. */
export function formatDayMonth(day: DateInput, lang: Lang): string {
  return writeDate(day, lang, { day: 'numeric', month: 'short' });
}

/** "Sat 3 Oct" (en) / "sob., 3 paź" (pl). */
export function formatDayShort(day: DateInput, lang: Lang): string {
  return writeDate(day, lang, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "Saturday 3 October" / "sobota, 3 października", for headings and screen readers. */
export function formatDayLong(
  day: DateInput,
  lang: Lang,
  opts: { weekday?: boolean; year?: boolean } = {},
): string {
  return writeDate(day, lang, {
    ...(opts.weekday === false ? {} : { weekday: 'long' }),
    day: 'numeric',
    month: 'long',
    ...(opts.year ? { year: 'numeric' } : {}),
  });
}

/** "Sat" / "sob.". */
export function formatWeekday(day: DateInput, lang: Lang): string {
  return writeDate(day, lang, { weekday: 'short' });
}

/** "October 2026" / "październik 2026", from a day or a `YYYY-MM` month. */
export function formatMonth(month: DateInput, lang: Lang): string {
  return writeDate(month, lang, { month: 'long', year: 'numeric' });
}

/** The name alone: "October" / "październik", or short: "Oct" / "paź". */
export function formatMonthName(
  month: DateInput,
  lang: Lang,
  style: 'long' | 'short' = 'long',
): string {
  return writeDate(month, lang, { month: style });
}

/** "Oct 2026" / "paź 2026", for an axis over more than a year. */
export function formatMonthYearShort(month: DateInput, lang: Lang): string {
  return writeDate(month, lang, { month: 'short', year: 'numeric' });
}

/** "28 Sep – 4 Oct". */
export function formatDayRange(from: DateInput, to: DateInput, lang: Lang): string {
  if (!toDate(from) || !toDate(to)) return NO_VALUE;
  return `${formatDayMonth(from, lang)} – ${formatDayMonth(to, lang)}`;
}

/** Local time from an ISO instant: "21:12". Never shows "UTC". */
export function formatTime(iso: DateInput, lang: Lang): string {
  return writeDate(iso, lang, { hour: '2-digit', minute: '2-digit' });
}

/** Local day and time of an instant: "3 Oct, 21:12". */
export function formatDateTime(iso: DateInput, lang: Lang): string {
  return toDate(iso) ? `${formatDayMonth(iso, lang)}, ${formatTime(iso, lang)}` : NO_VALUE;
}

// ---- Goals ----

/**
 * Calories, fat, carbs and envelope limits are LIMITS (over = bad); protein and fibre are
 * MINIMUMS (over = met). Within ±tolerance counts as on target.
 */
export type GoalKind = 'limit' | 'min';
export type GoalState = 'over' | 'onTarget' | 'under' | 'met' | 'short' | 'none';

/** Nutrition on-target band (decision record #3). Money is exact and uses no tolerance. */
export const GOAL_TOLERANCE = 0.03;

export function goalStatus(
  value: number | null | undefined,
  target: number | null | undefined,
  kind: GoalKind,
  tolerance = GOAL_TOLERANCE,
): { state: GoalState; diff: number } {
  if (!finite(value) || !finite(target) || target < 0) return { state: 'none', diff: 0 };
  const diff = value - target;
  const rel = target === 0 ? (value === 0 ? 0 : Infinity) : diff / target;
  if (kind === 'limit') {
    if (rel > tolerance) return { state: 'over', diff };
    return { state: rel >= -tolerance ? 'onTarget' : 'under', diff };
  }
  return { state: rel >= -tolerance ? 'met' : 'short', diff };
}
