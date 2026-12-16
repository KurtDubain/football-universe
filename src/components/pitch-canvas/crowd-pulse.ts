// The stand answering the moments that are not a goal.
//
// The crowd already rises for danger, tension and a goal, which covers the
// ball. It says nothing about the rest of a match: a card, a substitution, a
// corner being set up, a save that kept the ball out. On television those are
// exactly the moments the crowd is audible on, and the picture was holding
// perfectly still through all of them.
//
// Nothing here invents a moment. Every input is a window the renderer is
// already running — a beat on screen, a set piece being prepared, a shot
// result being shown — so the stand can only ever react to something the
// match already produced.

import { clamp } from './math';

/** A card or a substitution: the stand reacts, but it is not a goal. */
const BEAT_PULSE = 0.5;

/** A corner or a free kick being prepared: the stand gets up and waits. */
const SETUP_PULSE = 0.3;

/** A save, a block or a miss: the stand answers the chance it just watched. */
const OUTCOME_PULSE = 0.45;

/** Share of a window spent rising. Short: a crowd reacts before it thinks. */
const RISE_SHARE = 0.12;

export interface CrowdPulseInput {
  /** Frames left on a card or substitution beat; 0 when none is showing. */
  beatFrames: number;
  beatMaxFrames: number;
  /** True while a set piece is being prepared and the ball is not yet struck. */
  setPieceSetup: boolean;
  /** Frames left on a shot result window; 0 when none is showing. */
  outcomeFrames: number;
  outcomeMaxFrames: number;
}

/** 0..1: how much the stand should be on its feet for this frame. */
export function crowdPulseTarget(input: CrowdPulseInput): number {
  const beat = envelope(input.beatFrames, input.beatMaxFrames);
  const outcome = envelope(input.outcomeFrames, input.outcomeMaxFrames);
  return Math.max(
    BEAT_PULSE * beat,
    OUTCOME_PULSE * outcome,
    input.setPieceSetup ? SETUP_PULSE : 0,
  );
}

/**
 * Rises over the first few frames of a window, then falls away to nothing.
 *
 * A window that counted down linearly would put the peak at the moment the
 * beat appeared and hold it there; a real stand is already moving by the time
 * the card is out and is settling before the free kick is taken.
 */
function envelope(framesRemaining: number, maxFrames: number): number {
  if (!(framesRemaining > 0) || !(maxFrames > 0)) return 0;
  const progress = clamp(1 - framesRemaining / maxFrames, 0, 1);
  if (progress < RISE_SHARE) return progress / RISE_SHARE;
  return clamp(1 - (progress - RISE_SHARE) / (1 - RISE_SHARE), 0, 1);
}

/** Share of the gap to a target pulse a 60 fps frame closes. */
export const CROWD_PULSE_EASE = 0.12;

/**
 * One frame of easing toward a target pulse, at that frame's own tempo.
 *
 * The inputs above are steps — a beat starts, a set piece ends — and a step
 * fed straight into the stand pops the whole tier in a single frame, which
 * reads as a rendering glitch rather than as people getting up.
 */
export function easeCrowdPulse(current: number, target: number, frameScale = 1): number {
  if (!Number.isFinite(current)) return target;
  if (!Number.isFinite(target)) return current;
  const step = Number.isFinite(frameScale) ? Math.max(0, frameScale) : 1;
  return current + (target - current) * (1 - Math.pow(1 - CROWD_PULSE_EASE, step));
}
