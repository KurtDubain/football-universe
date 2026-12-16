// How much motion blur a ball has earned.
//
// The trail used to be the same ten samples at the same brightness whether the
// ball was rolling to a full back or travelling at a driven shot. A constant
// trail says "this ball is moving" and nothing about how fast, which is the
// one thing a trail is for. Everything here is derived from the samples the
// renderer already keeps, so nothing new has to be remembered per frame.

import { clamp } from './math';

export interface BallTrailEntry {
  x: number;
  y: number;
  size: number;
}

/**
 * Screen distance between two consecutive samples that counts as standing
 * still, in pixels.
 *
 * A ball rolling at walking pace covers a little under half a pixel per 60 fps
 * frame and the trail is sampled every other frame, so anything below this is
 * a ball nobody would call quick.
 */
const REST_STEP_PX = 0.8;

/**
 * Screen distance between two consecutive samples that earns the full trail.
 *
 * A struck shot leaves the boot at about 28 m/s; on the 500 px wide pitch that
 * is a little over two pixels a frame, sampled every other frame. The tight
 * camera magnifies it, which is why this is not simply the widest value.
 */
const FULL_STEP_PX = 4.2;

/** Brightness of the newest sample at full speed. */
const FULL_ALPHA = 0.35;

/** How much of that brightness a ball at rest keeps, so a slow ball is not invisible. */
const REST_ALPHA_SHARE = 0.45;

/** Screen distance the newest sample travelled since the one before it. */
export function ballTrailStep(entries: readonly BallTrailEntry[]): number {
  const newest = entries[entries.length - 1];
  const previous = entries[entries.length - 2];
  if (!newest || !previous) return 0;
  const step = Math.hypot(newest.x - previous.x, newest.y - previous.y);
  return Number.isFinite(step) ? step : 0;
}

/** 0..1: how much of a trail this speed has earned. */
export function ballTrailGain(step: number): number {
  if (!Number.isFinite(step)) return 0;
  return clamp((step - REST_STEP_PX) / (FULL_STEP_PX - REST_STEP_PX), 0, 1);
}

/**
 * Index of the oldest sample worth drawing.
 *
 * The newest sample is the ball itself and is never part of the trail, so a
 * history of one entry draws nothing at all.
 */
export function ballTrailStartIndex(gain: number, historyLength: number): number {
  if (historyLength <= 1) return historyLength;
  const segments = historyLength - 1;
  const drawn = Math.max(1, Math.round(clamp(gain, 0, 1) * segments));
  return historyLength - 1 - drawn;
}

/** Alpha of one sample: brighter toward the ball, and dimmer the slower it is going. */
export function ballTrailAlpha(index: number, historyLength: number, gain: number): number {
  if (historyLength <= 0) return 0;
  const share = REST_ALPHA_SHARE + (1 - REST_ALPHA_SHARE) * clamp(gain, 0, 1);
  return (index / historyLength) * FULL_ALPHA * share;
}
