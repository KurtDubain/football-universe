// The challenge that wins the ball back.
//
// A turnover already happens in the picture: the next move starts with the
// other side in possession and a spray of sparks where the ball was won. What
// was missing was a body. This module decides which two bodies the sparks
// belong to, and it only ever answers when the geometry already supports it —
// a challenger close enough to have reached the ball, and a dispossessed
// player close enough to have lost it. Otherwise it returns null and the
// turnover stays exactly what it was.
//
// Nothing here changes possession, the ball or the result. It is staging.

import { clamp } from './math';

const PITCH_LENGTH_METERS = 105;
const PITCH_WIDTH_METERS = 68;

/** How long a challenge is drawn, in 60 fps frames. */
export const CHALLENGE_FRAMES = 22;

/** How close the challenger must be to the ball, in metres. */
const CHALLENGE_REACH_METERS = 12;

/** How close the player who lost it must be, in metres. */
const TACKLED_REACH_METERS = 14;

export interface ChallengeCandidate {
  x: number;
  y: number;
  teamSide: 'home' | 'away';
}

export interface ChallengeInput {
  /** The ball, in normalized pitch coordinates. */
  ball: { x: number; y: number };
  /** Every player on the pitch, in the caller's own index order. */
  players: readonly ChallengeCandidate[];
  /** The side that has just won the ball. */
  winningSide: 'home' | 'away';
  /** Index of the player who had the ball before the turnover, if known. */
  previousHolderIndex: number | null;
}

export interface ChallengePlan {
  challengerIndex: number;
  /** Null when nobody was close enough to have been dispossessed. */
  tackledIndex: number | null;
}

function metres(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot((ax - bx) * PITCH_LENGTH_METERS, (ay - by) * PITCH_WIDTH_METERS);
}

/** The two players a turnover belongs to, or null when the geometry says no. */
export function pickChallenge(input: ChallengeInput): ChallengePlan | null {
  let challengerIndex = -1;
  let challengerDistance = Infinity;
  for (let index = 0; index < input.players.length; index += 1) {
    const player = input.players[index];
    if (player.teamSide !== input.winningSide) continue;
    const distance = metres(player.x, player.y, input.ball.x, input.ball.y);
    if (distance < challengerDistance) {
      challengerDistance = distance;
      challengerIndex = index;
    }
  }
  if (challengerIndex < 0 || challengerDistance > CHALLENGE_REACH_METERS) return null;

  let tackledIndex: number | null = null;
  const holder = input.previousHolderIndex === null ? null : input.players[input.previousHolderIndex];
  if (
    holder
    && holder.teamSide !== input.winningSide
    && metres(holder.x, holder.y, input.ball.x, input.ball.y) <= TACKLED_REACH_METERS
  ) {
    tackledIndex = input.previousHolderIndex;
  }
  return { challengerIndex, tackledIndex };
}

/**
 * 0..1 through a challenge: the lunge lands in the first third and the body
 * recovers over the rest.
 */
export function challengeProgress(framesRemaining: number, maxFrames = CHALLENGE_FRAMES): number {
  if (!(maxFrames > 0)) return 1;
  return clamp(1 - framesRemaining / maxFrames, 0, 1);
}
