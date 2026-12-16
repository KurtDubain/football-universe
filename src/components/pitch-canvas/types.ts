// Shared types, formation coordinates, and bounded presentation transforms for
// the PitchCanvas pipeline. Authoritative match effects live in the engine.

import type {
  PresentationChanceStyle,
  PresentationPlayStage,
  PresentationRestart,
  PresentationSetPiece,
} from '../../types/match-presentation';
import type { CoachFormation, MatchApproach } from '../../types/coach';

export type {
  MatchBallTouchCue,
  MatchPresentationAtmosphere,
  MatchPresentationCue,
  PresentationChanceStyle,
  PresentationPlayStage,
  PresentationRestart,
  PresentationSetPiece,
} from '../../types/match-presentation';

export type Role = 'GK' | 'DF' | 'MF' | 'FW';
export type PresentationPlayPattern =
  | 'build_up'
  | 'wing_overload'
  | 'central_combination'
  | 'switch_play'
  | 'counter'
  | 'recycle';

export interface FormationSlot {
  x: number;
  y: number;
  role: Role;
}

// Rendering coordinates are intentionally owned by the Canvas layer. The
// enum and role counts match the authoritative match formation, while these
// normalized points only describe how that shape reads on a top-down pitch.
export const FORMATION_LAYOUTS: Record<CoachFormation, FormationSlot[]> = {
  '4-3-3': [
    { x: 0.07, y: 0.5, role: 'GK' },
    { x: 0.22, y: 0.13, role: 'DF' }, { x: 0.20, y: 0.37, role: 'DF' },
    { x: 0.20, y: 0.63, role: 'DF' }, { x: 0.22, y: 0.87, role: 'DF' },
    { x: 0.37, y: 0.24, role: 'MF' }, { x: 0.34, y: 0.50, role: 'MF' },
    { x: 0.37, y: 0.76, role: 'MF' },
    { x: 0.52, y: 0.18, role: 'FW' }, { x: 0.55, y: 0.50, role: 'FW' },
    { x: 0.52, y: 0.82, role: 'FW' },
  ],
  '4-2-3-1': [
    { x: 0.07, y: 0.5, role: 'GK' },
    { x: 0.22, y: 0.13, role: 'DF' }, { x: 0.20, y: 0.37, role: 'DF' },
    { x: 0.20, y: 0.63, role: 'DF' }, { x: 0.22, y: 0.87, role: 'DF' },
    { x: 0.33, y: 0.35, role: 'MF' }, { x: 0.33, y: 0.65, role: 'MF' },
    { x: 0.46, y: 0.16, role: 'MF' }, { x: 0.44, y: 0.50, role: 'MF' },
    { x: 0.46, y: 0.84, role: 'MF' },
    { x: 0.57, y: 0.50, role: 'FW' },
  ],
  '4-4-2': [
    { x: 0.07, y: 0.5, role: 'GK' },
    { x: 0.22, y: 0.13, role: 'DF' }, { x: 0.20, y: 0.37, role: 'DF' },
    { x: 0.20, y: 0.63, role: 'DF' }, { x: 0.22, y: 0.87, role: 'DF' },
    { x: 0.37, y: 0.14, role: 'MF' }, { x: 0.35, y: 0.39, role: 'MF' },
    { x: 0.35, y: 0.61, role: 'MF' }, { x: 0.37, y: 0.86, role: 'MF' },
    { x: 0.54, y: 0.36, role: 'FW' }, { x: 0.54, y: 0.64, role: 'FW' },
  ],
  '5-4-1': [
    { x: 0.07, y: 0.5, role: 'GK' },
    { x: 0.21, y: 0.09, role: 'DF' }, { x: 0.19, y: 0.30, role: 'DF' },
    { x: 0.18, y: 0.50, role: 'DF' }, { x: 0.19, y: 0.70, role: 'DF' },
    { x: 0.21, y: 0.91, role: 'DF' },
    { x: 0.36, y: 0.14, role: 'MF' }, { x: 0.34, y: 0.39, role: 'MF' },
    { x: 0.34, y: 0.61, role: 'MF' }, { x: 0.36, y: 0.86, role: 'MF' },
    { x: 0.54, y: 0.50, role: 'FW' },
  ],
};

export function getFormationSlots(formation: CoachFormation = '4-3-3'): FormationSlot[] {
  return FORMATION_LAYOUTS[formation] ?? FORMATION_LAYOUTS['4-3-3'];
}

/**
 * Presentation-only posture derived from the frozen authoritative approach.
 *
 * The amplitudes are set by what a viewer can tell apart, not by what sounds
 * reasonable in isolation. Measured through the tactical camera on the 520-unit
 * drawing space, the previous values put a pressing midfield line 3.3 player
 * heights ahead of a low block's and 3.3 wider — a difference a test can see
 * and a viewer cannot, because one match only ever shows one of the two
 * shapes. A press now stands 4.9 player heights higher and 4.9 wider than a
 * low block: 10.5 m and 12 m, inside the range real teams occupy, and far
 * enough apart that the shape reads before the approach's name does.
 *
 * `broadcast-legibility.test.ts` holds both numbers, so a future edit that
 * quietly narrows the gap fails a test instead of a playtest.
 */
export function getTacticalFormationSlots(
  formation: CoachFormation = '4-3-3',
  approach: MatchApproach = 'balanced',
): FormationSlot[] {
  const base = getFormationSlots(formation);
  if (approach === 'balanced') return base;
  return base.map(slot => {
    if (slot.role === 'GK') return slot;
    const depth = approach === 'pressing'
      ? slot.role === 'FW' ? 0.04 : slot.role === 'MF' ? 0.046 : 0.026
      : approach === 'control'
        ? slot.role === 'MF' ? 0.022 : 0.008
        : approach === 'counter'
          ? slot.role === 'FW' ? 0.012 : slot.role === 'MF' ? -0.024 : -0.016
          : slot.role === 'FW' ? -0.02 : slot.role === 'MF' ? -0.054 : -0.042;
    const widthScale = approach === 'pressing'
      ? 1.08
      : approach === 'low_block'
        ? 0.84
        : approach === 'counter'
          ? 0.94
          : 0.98;
    return {
      ...slot,
      x: Math.max(0.05, Math.min(0.62, slot.x + depth)),
      y: Math.max(0.07, Math.min(0.93, 0.5 + (slot.y - 0.5) * widthScale)),
    };
  });
}

/** Legacy/default shape retained for focused helpers and historical replays. */
export const BASE_FORMATION = FORMATION_LAYOUTS['4-3-3'];

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  angularVel: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  initialSize: number;
  gravity: number;
  drag: number;        // velocity decay per frame (0 = none, 0.05 = strong)
  shape: 'circle' | 'rect' | 'streak';
  bounces: number;     // remaining bounces off the floor
  bounceY: number;     // floor y in canvas pixels
  blend: 'normal' | 'add'; // additive blend for sparks/glow
}

export interface PassPhase {
  passerIdx: number;
  receiverIdx: number;
  attackingHome: boolean;
  kind: 'pass' | 'shot';
  duration: number;
  hold: number;
  /**
   * How hard this pass is struck, as the speed it tends towards with distance.
   *
   * Flight time is derived from the distance the ball actually travels, so
   * when a pass is re-aimed at the receiver's live position the time has to be
   * derived again — from the new distance and from the same speed. Carrying
   * the ceiling on the phase is what lets the re-aim use the model the pass was
   * built with instead of guessing one.
   */
  speedCeilingMps?: number;
  arc: number;
  /** Signed top-down bend applied during flight; visual only. */
  swerve?: number;
  /** Frames spent in a stable setup before the ball is released. */
  releaseDelayFrames?: number;
  setPiece?: PresentationSetPiece;
  pattern?: PresentationPlayPattern;
  stage?: PresentationPlayStage;
  chanceStyle?: PresentationChanceStyle;
  restart?: PresentationRestart;
  intercepted: boolean; // pass gets stolen halfway through
  /**
   * The event names this receiver, so the pass may not be redirected.
   *
   * Build-up passes go to whoever is actually forward when the ball is
   * played, but the creator and the shooter are facts the simulation
   * produced and must arrive as themselves.
   */
  lockedReceiver?: boolean;
  /**
   * The player the event credits with creating the chance, when one is named.
   *
   * They are deliberately kept out of the build-up so the chance keeps the two
   * players the simulation named, which means nothing ever passes to them and
   * nothing pulls them forward either: without this they stand in their
   * formation slot while the move goes past them, and the ball has to come
   * twenty metres back to reach them.
   */
  creatorIdx?: number;
  /**
   * The player the event credits with the shot, on every phase of the move.
   *
   * The shooter receives nothing until the last pass, so without a target of
   * their own they hold a formation slot for the whole build-up and only
   * start running when the final ball is played — half a second, from thirty
   * metres out. Measured on a real replay, the shooter stood 20-31 m from
   * the planned release point and the shot was struck from somewhere they
   * were not.
   */
  shooterIdx?: number;
  /**
   * Where the chance will be struck from, known from the first phase.
   *
   * The shooter runs at this for the length of the move rather than for the
   * length of the last pass.
   */
  shotOrigin?: { x: number; y: number };
  sourceOverride?: { x: number; y: number };
  targetOverride?: { x: number; y: number };
}

// Per-player live position (smoothed) — used by physics + renderer.
export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  sprintT: number;
}
