// What a ball does to the goal it hits.
//
// Two things about a goal used to be drawn as if the goal were a diagram. The
// net rippled evenly from post to post wherever the ball actually went in, and
// the frame never moved at all. A shot into the top corner and a ball that
// rolled in along the ground produced the same picture, which is the whole
// difference between a goal and a goal.
//
// Everything here is a pure function of where the ball is and how far through
// the window we are, so the drawing layer stays a projection of these numbers
// rather than a place that remembers anything.

import { clamp } from './math';

/** Regulation goal mouth, in metres. */
export const GOAL_MOUTH_SPAN_METERS = 7.32;
export const GOAL_HEIGHT_METERS = 2.44;

/** How far the net is punched out where the ball hits it, in metres. */
const NET_PUNCH_METERS = 0.34;

/**
 * Distance from the ball at which the ripple has fallen to about a third of it.
 *
 * A goal net is a wide sheet under tension: the ball pushes a pocket out of it
 * and the shock travels, it does not lift the whole thing. 1.7 m is roughly a
 * quarter of the mouth, which is what a slow-motion replay of a goal shows.
 */
const NET_REACH_METERS = 1.7;

/** How fast the ripple runs outward, in radians per unit of window progress. */
const NET_RATE = 13;

/** How tight the ripple is, in radians per metre of net. */
const NET_WAVELENGTH = 2.4;

export interface NetRippleInput {
  /** 0..1 across the mouth, near post to far post. */
  across: number;
  /** 0..1 up the net, ground to crossbar. */
  up: number;
  /** 0..1 through the celebration window; 0 is the frame the ball went in. */
  t: number;
  /** 0..1 across the mouth where the ball is. */
  impactAcross: number;
  /** 0..1 up the net where the ball is. */
  impactUp: number;
}

/**
 * How far the net is displaced at one point, in metres.
 *
 * The sign is a wave, not a direction: the drawing layer applies it along the
 * screen vertical it already uses for the bar, so the same number reads the
 * same way in a portrait frame.
 */
export function netRippleMeters(input: NetRippleInput): number {
  const across = clamp(input.across, 0, 1);
  const up = clamp(input.up, 0, 1);
  const t = clamp(input.t, 0, 1);
  const impactAcross = clamp(input.impactAcross, 0, 1);
  const impactUp = clamp(input.impactUp, 0, 1);

  const distance = Math.hypot(
    (across - impactAcross) * GOAL_MOUTH_SPAN_METERS,
    (up - impactUp) * GOAL_HEIGHT_METERS,
  );
  const reach = Math.exp(-distance / NET_REACH_METERS);
  const life = Math.pow(1 - t, 1.4);
  // cos, not sin: on the frame the ball arrives the net is already pushed out
  // as far as it goes. A sine starts from nothing, which draws a ball that has
  // hit the net and a net that has not noticed yet.
  return Math.cos(t * NET_RATE - distance * NET_WAVELENGTH) * NET_PUNCH_METERS * reach * life;
}

export interface GoalFrameShakeInput {
  /** Frames left in the shake, counting down. */
  framesRemaining: number;
  /** Frames the shake started with. */
  maxFrames: number;
  /** A running frame counter, so successive frames do not repeat a pose. */
  frame: number;
  /** Peak displacement in pixels on the first frame. */
  strengthPx: number;
}

export interface GoalFrameShake {
  x: number;
  y: number;
}

/**
 * How far the posts and bar are knocked off their line this frame, in pixels.
 *
 * A real frame is bolted down and does not visibly move, but a goal that
 * leaves the woodwork perfectly still reads as a sticker, and a ball off the
 * post is the one moment in a match where the frame is the story. The shake is
 * therefore short, small, and decays quadratically so the last frames are a
 * settle rather than a rattle.
 */
export function goalFrameShake(input: GoalFrameShakeInput): GoalFrameShake {
  const remaining = Number.isFinite(input.framesRemaining) ? input.framesRemaining : 0;
  const max = Number.isFinite(input.maxFrames) ? input.maxFrames : 0;
  const strength = Number.isFinite(input.strengthPx) ? input.strengthPx : 0;
  if (remaining <= 0 || max <= 0 || strength <= 0) return { x: 0, y: 0 };

  const life = clamp(remaining / max, 0, 1);
  const amplitude = strength * life * life;
  const frame = Number.isFinite(input.frame) ? input.frame : 0;
  return {
    x: Math.sin(frame * 1.9) * amplitude,
    y: Math.cos(frame * 2.3) * amplitude * 0.55,
  };
}
