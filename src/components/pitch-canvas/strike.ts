import { clamp } from './math';

/** How long a strike's follow-through takes, in 60 fps frames. */
export const STRIKE_FOLLOW_FRAMES = 14;

/**
 * Progress of a strike, keyed to the frame the ball actually leaves the foot.
 *
 * 0.5 is contact: the swing peaks there and the follow-through runs out over
 * `followFrames`, so the `sin(progress * PI)` wave a figure draws its leg from
 * is at its maximum exactly when the ball goes.
 *
 * Reading the phase as a whole put the peak in the middle of a shot that
 * releases near its end — the leg was already back down when the ball left —
 * and a pass that releases on its first frame never showed a swing at all.
 */
export function strikeActionProgress(
  phaseFrame: number,
  releaseDelayFrames: number,
  followFrames = STRIKE_FOLLOW_FRAMES,
): number {
  const release = Math.max(0, releaseDelayFrames);
  if (phaseFrame <= release) {
    return release > 0 ? 0.5 * clamp(phaseFrame / release, 0, 1) : 0.5;
  }
  return 0.5 + 0.5 * clamp((phaseFrame - release) / Math.max(1, followFrames), 0, 1);
}
