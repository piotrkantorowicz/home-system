/** A value axis fitted to the data: it need not start at zero. */
export interface ValueScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

const NICE = [1, 2, 2.5, 5, 10];
/** How many steps the data is spread over, at most one more after rounding outwards. */
const STEPS = 4;
/** Money has two decimals, so a finer step would repeat its labels. */
const MIN_STEP = 0.01;

const round = (value: number) => Math.round(value * 100) / 100;

export function fitScale(values: readonly number[]): ValueScale {
  let low = Math.min(...values);
  let high = Math.max(...values);
  // A flat line sits in the middle, with a twentieth of its value above and below.
  if (low === high) {
    const pad = Math.abs(low) / 20 || 1;
    low = low === 0 ? 0 : low - pad;
    high += pad;
  }
  const raw = (high - low) / STEPS;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(MIN_STEP, (NICE.find((n) => n * magnitude >= raw) ?? 10) * magnitude);
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => round((first + i) * step));
  return { min: ticks[0] ?? 0, max: ticks.at(-1) ?? 0, step, ticks };
}
