export type WeightProgressDirection = 'losing' | 'gaining' | 'maintaining';

export interface WeightProgressInput {
  start: number;
  current: number;
  target: number;
}

export interface WeightProgressResult {
  kgRemaining: number;
  percentComplete: number;
  direction: WeightProgressDirection;
  /** The weight is nearer to the target than it was at the start. */
  closerToTarget: boolean;
}

const MAINTAINING_THRESHOLD_KG = 0.5;
const AT_TARGET_TOLERANCE_KG = 0.01;

export function computeWeightProgress({
  start,
  current,
  target,
}: WeightProgressInput): WeightProgressResult {
  const totalDelta = target - start;
  const achievedDelta = current - start;

  let direction: WeightProgressDirection;
  if (Math.abs(achievedDelta) < MAINTAINING_THRESHOLD_KG) {
    direction = 'maintaining';
  } else if (achievedDelta < 0) {
    direction = 'losing';
  } else {
    direction = 'gaining';
  }

  // A plan that starts at its target is complete only while the weight stays there.
  const onTarget = Math.abs(target - current) < AT_TARGET_TOLERANCE_KG;

  const closerToTarget = Math.abs(target - current) < Math.abs(target - start);
  // Passing the target counts only while the weight stays nearer to it than at the start.
  const passed = totalDelta !== 0 && achievedDelta / totalDelta >= 1;

  let percentComplete: number;
  if (totalDelta === 0) {
    percentComplete = onTarget ? 100 : 0;
  } else if (passed && !closerToTarget) {
    percentComplete = 0;
  } else {
    const ratio = achievedDelta / totalDelta;
    percentComplete = Math.max(0, Math.min(100, ratio * 100));
  }

  // If target reached, or passed and still near, nothing remains.
  const targetReached = totalDelta === 0 ? onTarget : passed && closerToTarget;
  const kgRemaining = targetReached ? 0 : Math.abs(target - current);

  return { kgRemaining, percentComplete, direction, closerToTarget };
}
