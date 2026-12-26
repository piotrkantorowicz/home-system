/**
 * Reading an amount a person typed or pasted. Money stays text end to end: this only checks the
 * grouping, takes the thousands separators out and writes the decimal mark as a point — it never
 * turns the amount into a number. An amount that could mean two things is refused, never guessed.
 */
export type AmountProblem = 'invalid' | 'ambiguous' | 'tooLarge';

export type ParsedAmount =
  { amount: string; problem?: never } | { amount?: never; problem: AmountProblem };

/** The server's `Money` types take `^\d{1,10}(\.\d{1,2})?$`, so 9999999999.99 at most. */
const MAX_WHOLE_DIGITS = 10;

// Exactly one ordinary, no-break (U+00A0), narrow no-break (U+202F) or thin (U+2009) space: what
// banks and this app put between thousands. A tab or a run of spaces may be two spreadsheet cells.
const SPACE = '[ \\u00a0\\u202f\\u2009]';
const DECIMALS = '(\\d{1,2})';
const mark = (separator: string) => `\\s*${separator}\\s*${DECIMALS}`;

const PLAIN = new RegExp(`^(\\d+)(?:${mark('[.,]')})?$`);
const GROUPED = [
  // "1 234", "1 234,50", "1 234.50"
  new RegExp(`^([1-9]\\d{0,2}(?:${SPACE}\\d{3})+)(?:${mark('[.,]')})?$`),
  // "1.234,50", and "1,234.50"
  new RegExp(`^([1-9]\\d{0,2}(?:\\.\\d{3})+)${mark(',')}$`),
  new RegExp(`^([1-9]\\d{0,2}(?:,\\d{3})+)${mark('\\.')}$`),
  // "1.234.567": two separators of one kind can only be thousands.
  /^([1-9]\d{0,2}(?:\.\d{3}){2,})$/,
  /^([1-9]\d{0,2}(?:,\d{3}){2,})$/,
];
// "1.234" is 1234 to some and 1.23 (and a bit) to others.
const AMBIGUOUS = /^[1-9]\d{0,2}\s*[.,]\s*\d{3}$/;

export function parseAmount(text: string): ParsedAmount {
  const trimmed = text.trim();
  if (AMBIGUOUS.test(trimmed)) return { problem: 'ambiguous' };
  const plain = PLAIN.exec(trimmed);
  const match = plain ?? GROUPED.map((pattern) => pattern.exec(trimmed)).find(Boolean);
  if (!match) return { problem: 'invalid' };
  const [, grouped = '', decimals] = match;
  const whole = grouped.replace(/\D/g, '');
  if (whole.length > MAX_WHOLE_DIGITS) {
    // Leading zeros do not make an amount large.
    return { problem: /^0*$/.test(whole.slice(0, -MAX_WHOLE_DIGITS)) ? 'invalid' : 'tooLarge' };
  }
  return { amount: decimals === undefined ? whole : `${whole}.${decimals}` };
}

/**
 * The message key for an amount a form refused. `fallback` covers what is not a problem of its
 * own, including a well-formed amount the form does not take (such as zero).
 */
export function amountErrorKey<K extends string>(text: string, fallback: K) {
  const { problem } = parseAmount(text);
  if (problem === 'ambiguous') return 'amount_ambiguous';
  if (problem === 'tooLarge') return 'amount_too_large';
  return fallback;
}
