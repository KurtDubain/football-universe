import { boxCameraEngaged } from './projection';

/**
 * The tight camera, held for the length of a shot.
 *
 * A director commits to the lens and holds it until the outcome resolves. The
 * frame loop used to re-read the ball's distance to the goal every frame, so a
 * long shot cut in when the ball crossed 27 m and cut straight back out when a
 * rebound or a deflection drifted past the release reach — a burst of cuts
 * inside a single shot, which is the one thing a real broadcast never does.
 *
 * The lens may still be taken mid-flight, because the cut into the penalty
 * area as the ball arrives is the best moment of the shot. What it may not do
 * is give the shot back before the outcome has played.
 */
export interface ShotLensState {
  /** The tight camera owns the shot. */
  engaged: boolean;
  /** A shot has been struck and its outcome has not resolved yet. */
  locked: boolean;
}

export interface ShotLensInput {
  /** A shot phase is live. */
  shotLive: boolean;
  /** The result presentation — outcome label or goal celebration — is running. */
  resultBusy: boolean;
  /** The moment deserves a tight camera at all. */
  urgent: boolean;
  attackingRight: boolean;
  /** Ball position along the pitch, 0..1. */
  ballLengthFraction: number;
}

export const INITIAL_SHOT_LENS: ShotLensState = { engaged: false, locked: false };

export function stepShotLens(state: ShotLensState, input: ShotLensInput): ShotLensState {
  const holding = input.shotLive || input.resultBusy;
  if (state.locked && holding) return state;

  const engaged = input.urgent
    ? boxCameraEngaged(input.attackingRight, input.ballLengthFraction, state.engaged)
    : false;
  return { engaged, locked: holding && engaged };
}
