import { normalizeAmount, toMinor } from './money';

/** The server takes 2 to 20 lines. */
export const MAX_LINES = 20;

/** One category of a split expense as it is typed. */
export interface CategoryLineText {
  category: string;
  amount: string;
}

/**
 * The minor units that no line has yet; negative when the lines are more than the amount, and `null`
 * without a valid amount. A line that is empty or not valid yet counts as nothing.
 */
export function leftToAssign(
  amount: string | null,
  lines: readonly CategoryLineText[],
  currency: string,
): number | null {
  if (amount === null) return null;
  return lines.reduce((left, line) => {
    const part = normalizeAmount(line.amount, currency);
    return part === null ? left : left - toMinor(part);
  }, toMinor(amount));
}
