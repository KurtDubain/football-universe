// A player leaving the pitch and one coming on.
//
// A substitution and a red card used to happen between two frames: the
// outgoing player vanished from the roster and the incoming one was already
// standing in the slot. The beat that shows the board is the natural place to
// stage the walk, and the walk outlives it — a player jogs off in four
// seconds, the board is only up for under two.
//
// Everything here is a position along a straight line, so the drawing layer
// stays a projection of these numbers.

import { clamp } from './math';

/** Frames a player coming on takes to reach the slot. */
export const BEAT_WALK_ARRIVE_FRAMES = 200;

/** Frames a player going off takes to reach the touchline. */
export const BEAT_WALK_LEAVE_FRAMES = 300;

export interface BeatWalkPoint {
  x: number;
  y: number;
}

export interface BeatWalkStep {
  x: number;
  y: number;
  /** Velocity per 60 fps frame, so the figure strides in the direction it walks. */
  vx: number;
  vy: number;
}

/**
 * How far along the walk a player is, 0..1.
 *
 * Eased at both ends: a walk that starts at full pace and stops dead reads as
 * a slide, and a player who accelerates off the mark looks like a sprinter.
 */
export function beatWalkProgress(framesElapsed: number, maxFrames: number): number {
  if (!(maxFrames > 0) || !Number.isFinite(framesElapsed)) return 1;
  const t = clamp(framesElapsed / maxFrames, 0, 1);
  return t * t * (3 - 2 * t);
}

/** One frame of a walk between two points. */
export function beatWalkStep(
  from: BeatWalkPoint,
  to: BeatWalkPoint,
  framesElapsed: number,
  maxFrames: number,
): BeatWalkStep {
  const progress = beatWalkProgress(framesElapsed, maxFrames);
  const previous = beatWalkProgress(framesElapsed - 1, maxFrames);
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    vx: (to.x - from.x) * (progress - previous),
    vy: (to.y - from.y) * (progress - previous),
  };
}
