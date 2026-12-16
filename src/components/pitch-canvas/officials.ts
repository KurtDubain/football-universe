// Where the referee stands.
//
// A foul stoppage already gathers the players who were near enough to have an
// opinion around a spot on the pitch, and the commentary says a referee blew
// the whistle — but nothing was ever drawn there, so the ring of players
// formed around a man who did not exist. This module decides where he is.
//
// Two rules, both staging rather than fact: he trails play at a distance
// instead of standing on it, and when the whistle goes he is the reason the
// ring has a centre. Nothing here can create or change a match event.

import { clamp } from './math';

/** How far behind the ball he trails, as a fraction of the pitch length. */
const TRAIL_X = 0.085;

/** How far to the side he keeps, as a fraction of the pitch width. */
const OFFSET_Y = 0.13;

/** Where he stands relative to the dead ball when the whistle has gone. */
const STOPPAGE_OFFSET = { x: 0.04, y: -0.036 };

/** Closest he will ever stand to the ball, in pitch-length fractions. */
export const REFEREE_MIN_BALL_GAP = 0.05;

/** Fastest he moves, in pitch fractions per 60 fps frame (about 7.5 m/s). */
const MAX_STEP = 0.0012;

export interface RefereeInput {
  /** The ball, in normalized pitch coordinates. */
  ball: { x: number; y: number };
  /** 1 when the attack is running toward x = 1, -1 when toward x = 0. */
  attackDirection: 1 | -1;
  /** The spot the whistle was blown on, or null while play is running. */
  stoppageSpot: { x: number; y: number } | null;
}

/** Where he wants to be this frame, in normalized pitch coordinates. */
export function refereeTarget(input: RefereeInput): { x: number; y: number } {
  if (input.stoppageSpot) {
    return {
      x: clamp(input.stoppageSpot.x + STOPPAGE_OFFSET.x, 0.06, 0.94),
      y: clamp(input.stoppageSpot.y + STOPPAGE_OFFSET.y, 0.08, 0.92),
    };
  }
  const { ball, attackDirection } = input;
  // He keeps to the side of the ball with more pitch on it, so he is never
  // squeezed against a touchline and never in the way of a wide player.
  const side = ball.y > 0.5 ? -1 : 1;
  // Trailing the play is the normal case, but a ball in the last few metres of
  // the pitch leaves no room behind it — and a referee standing over the ball
  // hides the one thing the viewer is watching, because the ball is drawn in
  // the same depth list. So he goes in front instead when behind is off the
  // pitch. Both candidates keep at least `MIN_BALL_GAP` away.
  const behind = ball.x - attackDirection * TRAIL_X;
  const front = ball.x + attackDirection * TRAIL_X;
  const onPitch = (candidate: number) => candidate >= 0.06 && candidate <= 0.94;
  const x = onPitch(behind) ? behind : onPitch(front) ? front : clamp(behind, 0.06, 0.94);
  return {
    x,
    y: clamp(ball.y + side * OFFSET_Y, 0.08, 0.92),
  };
}

/**
 * One frame of movement toward the target.
 *
 * A referee who teleports to where play has gone is worse than no referee at
 * all, so he closes the gap at a bounded pace and eases the last of it.
 */
export function stepReferee(
  current: { x: number; y: number },
  target: { x: number; y: number },
  frameScale = 1,
): { x: number; y: number } {
  const step = Number.isFinite(frameScale) ? Math.max(0, frameScale) : 1;
  const dx = target.x - current.x;
  const dy = target.y - current.y;
  const distance = Math.hypot(dx, dy);
  if (!(distance > 0) || step <= 0) return { x: current.x, y: current.y };
  const travel = Math.min(MAX_STEP * step, distance * 0.08 * step);
  const share = Math.min(1, travel / distance);
  return { x: current.x + dx * share, y: current.y + dy * share };
}
