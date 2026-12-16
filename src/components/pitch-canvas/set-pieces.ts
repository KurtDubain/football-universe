import { clamp, lerp, seededRand } from './math';
import { BASE_FORMATION, type FormationSlot, type PassPhase, type PresentationSetPiece, type Role } from './types';

export interface SetPieceSequenceOptions {
  attackingHome: boolean;
  setPiece: PresentationSetPiece;
  side?: 'left' | 'right' | 'central';
  delivery?: 'near_post' | 'far_post' | 'central' | 'cutback' | 'direct';
  forceShot: boolean;
  shooterIdx?: number;
  creatorIdx?: number;
  formation?: FormationSlot[];
}

/**
 * A corner or a free kick is lofted and hangs, so it covers the ground slower
 * than a driven pass of the same length. At the thirty metres a delivery
 * actually travels this lands beside the hand-tuned 92-102 frames the phase is
 * built with, so a re-aim keeps the ball in the air for the time it should.
 */
const SET_PIECE_DELIVERY_CEILING_MPS = 20;

/**
 * Frames a set piece spends forming before the run-up begins.
 *
 * The renderer used to write every player straight to their set-piece position
 * on the frame the scene loaded, so a corner could move a defender the length
 * of the pitch between two frames. The players now walk to their marks, and
 * this is the time they are given. It is added to the release delay and to the
 * duration together, so the delivery itself takes exactly as long as it did.
 */
export const SET_PIECE_SETUP_FRAMES = 90;

/**
 * Where a penalty is struck from, as a fraction of the pitch length.
 *
 * The geometric spot is 11 m out; this is the point the penalty phase uses as
 * its source, and the shootout wait puts the ball on the same point so the
 * kick starts without the ball moving.
 */
export const PENALTY_SOURCE_X = 0.88;

/**
 * How far from their mark a set-piece actor is staged when the scene loads.
 *
 * A dead ball is awarded at the end of a scene that can be anywhere on the
 * pitch, so the players around it are not where a corner needs them. Measured
 * on real replays the twenty-one walking actors were 21-37 m from their marks
 * on average and up to 76 m away; at an honest jog that is four to eight
 * seconds, which no setup window a match can afford covers.
 *
 * Walking that ground was never going to read as a corner, because it is not
 * one: it is a team crossing the pitch from wherever the last unrelated scene
 * happened to end. A broadcast cuts from the ball going out to the players
 * assembling, so the cut into a dead ball is where they assemble, and this is
 * how much of the approach is left to actually show. 4.7 m is what a player
 * already at their own jog pace covers and still stops cleanly inside the
 * ninety frames above.
 */
export const SET_PIECE_STAGE_RADIUS = 0.045;

/**
 * Stage one actor for a set-piece scene: at most `radius` from `mark`, on the
 * line they were already standing on, moving toward it at `entrySpeed`.
 *
 * An actor who is already inside the radius is left exactly where they are and
 * simply keeps walking, so staging never moves anyone who did not need it.
 * `entrySpeed` is the actor's own role pace, which is what they would be
 * carrying into the box; starting from rest costs most of the setup window to
 * acceleration alone.
 */
export function stageSetPieceActor(
  current: { x: number; y: number },
  mark: { x: number; y: number },
  entrySpeed: number,
  radius = SET_PIECE_STAGE_RADIUS,
): { x: number; y: number; vx: number; vy: number } {
  const dx = mark.x - current.x;
  const dy = mark.y - current.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= 0.0001) return { x: mark.x, y: mark.y, vx: 0, vy: 0 };
  const unitX = dx / distance;
  const unitY = dy / distance;
  if (distance <= radius) {
    return { x: current.x, y: current.y, vx: unitX * entrySpeed, vy: unitY * entrySpeed };
  }
  return {
    x: clamp(mark.x - unitX * radius, 0.03, 0.97),
    y: clamp(mark.y - unitY * radius, 0.05, 0.95),
    vx: unitX * entrySpeed,
    vy: unitY * entrySpeed,
  };
}

function closestSlot(formation: FormationSlot[], role: Role, targetY: number): number {
  return formation
    .map((slot, index) => ({ slot, index }))
    .filter(entry => entry.slot.role === role)
    .sort((left, right) => Math.abs(left.slot.y - targetY) - Math.abs(right.slot.y - targetY)
      || left.index - right.index)[0]?.index ?? 6;
}

export function generateSetPieceSequence(
  seed: number,
  options: SetPieceSequenceOptions,
): { phases: PassPhase[]; endsInShot: boolean } {
  const r = (salt: number) => seededRand(seed * 11 + salt);
  const formation = options.formation ?? BASE_FORMATION;
  const attackDirection = options.attackingHome ? 1 : -1;
  const goalX = options.attackingHome ? 0.985 : 0.015;

  if (options.setPiece === 'penalty') {
    const shooterIdx = options.shooterIdx ?? closestSlot(formation, 'FW', 0.5);
    return {
      endsInShot: true,
      phases: [{
        passerIdx: shooterIdx,
        receiverIdx: shooterIdx,
        attackingHome: options.attackingHome,
        kind: 'shot',
        duration: 72 + SET_PIECE_SETUP_FRAMES,
        releaseDelayFrames: 48 + SET_PIECE_SETUP_FRAMES,
        hold: 20,
        arc: 0.05,
        swerve: (r(34) - 0.5) * 0.25,
        intercepted: false,
        setPiece: 'penalty',
        sourceOverride: { x: options.attackingHome ? PENALTY_SOURCE_X : 1 - PENALTY_SOURCE_X, y: 0.5 },
      }],
    };
  }

  const side = options.side === 'central' || !options.side
    ? (r(1) < 0.5 ? 'left' : 'right')
    : options.side;

  if (options.setPiece === 'direct_free_kick') {
    const takerIdx = options.shooterIdx ?? options.creatorIdx ?? closestSlot(formation, 'MF', 0.5);
    const source = {
      x: options.attackingHome ? 0.76 + r(2) * 0.06 : 0.24 - r(2) * 0.06,
      y: 0.42 + r(3) * 0.16,
    };
    const blockedTarget = {
      x: source.x + attackDirection * 0.11,
      y: source.y + (r(4) - 0.5) * 0.06,
    };
    return {
      endsInShot: options.forceShot,
      phases: [{
        passerIdx: takerIdx,
        receiverIdx: takerIdx,
        attackingHome: options.attackingHome,
        kind: options.forceShot ? 'shot' : 'pass',
        duration: (options.forceShot ? 112 : 104) + SET_PIECE_SETUP_FRAMES,
        releaseDelayFrames: 84 + SET_PIECE_SETUP_FRAMES,
        hold: options.forceShot ? 20 : 26,
        arc: options.forceShot ? 0.2 : 0.35,
        swerve: options.forceShot ? (r(5) - 0.5) * 1.1 : undefined,
        intercepted: false,
        setPiece: 'direct_free_kick',
        sourceOverride: source,
        ...(!options.forceShot && { targetOverride: blockedTarget }),
      }],
    };
  }

  const isCorner = options.setPiece === 'corner';
  const fallbackTaker = closestSlot(formation, 'MF', side === 'left' ? 0.22 : 0.78);
  const takerIdx = options.creatorIdx ?? fallbackTaker;
  const shooterIdx = options.shooterIdx ?? closestSlot(formation, 'FW', 0.42 + r(6) * 0.16);
  const sourceX = isCorner
    ? (options.attackingHome ? 0.965 : 0.035)
    : (options.attackingHome ? 0.72 + r(7) * 0.05 : 0.28 - r(7) * 0.05);
  const sourceY = side === 'left' ? (isCorner ? 0.055 : 0.18) : (isCorner ? 0.945 : 0.82);
  const delivery = options.delivery ?? 'central';
  const targetY = delivery === 'near_post'
    ? (side === 'left' ? 0.39 : 0.61)
    : delivery === 'far_post'
      ? (side === 'left' ? 0.62 : 0.38)
      : delivery === 'cutback'
        ? 0.5 + (r(8) - 0.5) * 0.12
        : 0.46 + r(8) * 0.08;
  const deliveryTarget = {
    x: options.attackingHome ? (delivery === 'cutback' ? 0.82 : 0.89) : (delivery === 'cutback' ? 0.18 : 0.11),
    y: targetY,
  };
  const deliveryPhase: PassPhase = {
    passerIdx: takerIdx,
    receiverIdx: shooterIdx,
    attackingHome: options.attackingHome,
    kind: 'pass',
    duration: (isCorner ? 102 : 92) + SET_PIECE_SETUP_FRAMES,
    releaseDelayFrames: (isCorner ? 70 : 62) + SET_PIECE_SETUP_FRAMES,
    hold: options.forceShot ? 8 : 24,
    arc: isCorner ? 0.92 : 0.76,
    intercepted: false,
    setPiece: options.setPiece,
    speedCeilingMps: SET_PIECE_DELIVERY_CEILING_MPS,
    sourceOverride: { x: sourceX, y: sourceY },
    targetOverride: deliveryTarget,
  };
  if (!options.forceShot) return { phases: [deliveryPhase], endsInShot: false };

  return {
    endsInShot: true,
    phases: [
      deliveryPhase,
      {
        passerIdx: shooterIdx,
        receiverIdx: shooterIdx,
        attackingHome: options.attackingHome,
        kind: 'shot',
        duration: 30,
        releaseDelayFrames: 6,
        hold: 18,
        arc: 0.08 + r(9) * 0.14,
        swerve: (r(10) - 0.5) * 0.45,
        intercepted: false,
        setPiece: options.setPiece,
        sourceOverride: deliveryTarget,
        targetOverride: { x: goalX, y: 0.43 + r(11) * 0.14 },
      },
    ],
  };
}

/**
 * Where the taker stands while the ball is waiting to be struck.
 *
 * A dead ball used to teleport the taker onto the ball at scene start and
 * hold them there for the whole run-up, so the most deliberate moment in
 * football played as a statue. This walks them in from behind and outside the
 * ball instead, accelerating into the strike.
 *
 * `releaseProgress` is 0 at the start of the run-up and 1 when the ball is
 * struck. The default of 1 keeps every caller that only needs the settled
 * position — scene staging, tests — unchanged.
 */
function setPieceRunUpTarget(
  source: { x: number; y: number },
  attackDirection: number,
  releaseProgress: number,
): { x: number; y: number } {
  if (releaseProgress >= 1) return source;
  const start = {
    x: source.x + attackDirection * 0.028,
    y: source.y + (source.y < 0.5 ? -0.045 : 0.045),
  };
  const approach = clamp(releaseProgress / 0.78, 0, 1);
  const eased = Math.pow(approach, 1.6);
  return { x: lerp(start.x, source.x, eased), y: lerp(start.y, source.y, eased) };
}

/**
 * The run an attacker makes in the box while a delivery is in the air.
 *
 * A corner used to be a crowd standing on marks: everyone walked to a spot
 * during the setup window and then stood on it until the ball arrived, which
 * is the one thing a corner never looks like. The marks stay exactly where
 * they were — the delivery still meets a player who is where the ball is
 * going — and what changes is the road each attacker takes to them.
 *
 * Three runs, chosen by slot so the box has a shape rather than a scrum:
 * two that come across the front of the defenders from opposite sides, so
 * their paths actually cross, and one that starts on the goal line and drops
 * off it, which is the run a cutback is played to. The setup window walks
 * everyone to the start of their run (`runProgress` 0) and the run-up plus the
 * flight is what carries them onto the mark.
 */
function setPieceBoxRun(
  mark: { x: number; y: number },
  formIdx: number,
  attackDirection: number,
  runProgress: number,
): { x: number; y: number } {
  const kind = formIdx % 3;
  // The lateral direction is fixed by slot, not by where the mark happens to
  // fall: two attackers whose marks are on the same side of the box still
  // have to come at them from opposite directions for the runs to cross.
  const start = kind === 0
    ? { x: mark.x - attackDirection * 0.05, y: mark.y + 0.07 }
    : kind === 1
      ? { x: mark.x - attackDirection * 0.04, y: mark.y - 0.07 }
      : { x: mark.x + attackDirection * 0.05, y: mark.y };
  const t = clamp(runProgress, 0, 1);
  const eased = 1 - (1 - t) * (1 - t);
  return {
    x: clamp(lerp(start.x, mark.x, eased), 0.03, 0.97),
    y: clamp(lerp(start.y, mark.y, eased), 0.05, 0.95),
  };
}

export function setPiecePlayerTarget(
  playerIndex: number,
  isHomeTeam: boolean,
  role: Role,
  phase: PassPhase,
  formation: FormationSlot[] = BASE_FORMATION,
  releaseProgress = 1,
  runProgress = 1,
): { x: number; y: number } | undefined {
  if (!phase.setPiece) return undefined;
  const formIdx = playerIndex % 11;
  const attackingTeam = isHomeTeam === phase.attackingHome;
  const attackDirection = phase.attackingHome ? 1 : -1;
  const ownGoalX = isHomeTeam ? 0.03 : 0.97;
  const attackGoalX = phase.attackingHome ? 0.97 : 0.03;
  const source = phase.sourceOverride ?? formation[phase.passerIdx];
  const roleIndices = formation.flatMap((slot, index) => slot.role === role ? [index] : []);
  const roleRank = Math.max(0, roleIndices.indexOf(formIdx));

  if (phase.setPiece === 'penalty') {
    if (attackingTeam) {
      if (formIdx === phase.passerIdx) return setPieceRunUpTarget(source, attackDirection, releaseProgress);
      return { x: 0.5 - attackDirection * 0.07, y: formation[formIdx].y };
    }
    if (role === 'GK') return { x: ownGoalX, y: 0.5 };
    return { x: 0.5 + attackDirection * 0.07, y: formation[formIdx].y };
  }

  if (phase.setPiece === 'direct_free_kick') {
    if (attackingTeam) {
      if (formIdx === phase.passerIdx) return setPieceRunUpTarget(source, attackDirection, releaseProgress);
      if (role === 'FW') return { x: source.x - attackDirection * 0.04, y: formation[formIdx].y };
      return undefined;
    }
    if (role === 'GK') return { x: ownGoalX, y: 0.5 + (source.y - 0.5) * 0.18 };
    if (role === 'DF') {
      const wallRank = Math.max(0, Math.min(3, roleRank));
      return {
        x: source.x + attackDirection * 0.075,
        y: source.y + (wallRank - 1.5) * 0.035,
      };
    }
    return undefined;
  }

  if (attackingTeam) {
    if (formIdx === phase.passerIdx) return setPieceRunUpTarget(source, attackDirection, releaseProgress);
    if (role === 'GK') return undefined;
    if (role === 'DF') return {
      x: attackGoalX - attackDirection * (0.34 + (formIdx % 2) * 0.05),
      y: formation[formIdx].y,
    };
    const lane = 0.28 + ((formIdx * 7) % 5) * 0.11;
    return setPieceBoxRun(
      {
        x: attackGoalX - attackDirection * (0.07 + ((formIdx * 7) % 3) * 0.025),
        y: Math.max(0.24, Math.min(0.76, lane)),
      },
      formIdx,
      attackDirection,
      runProgress,
    );
  }

  if (role === 'GK') return { x: ownGoalX, y: 0.5 };
  if (role === 'FW') return {
    x: ownGoalX + (isHomeTeam ? 0.3 : -0.3),
    y: formation[formIdx].y,
  };
  const laneRank = roleRank;
  const laneCount = Math.max(1, roleIndices.length);
  return {
    x: ownGoalX + (isHomeTeam ? 0.07 + (laneRank % 2) * 0.025 : -0.07 - (laneRank % 2) * 0.025),
    y: Math.max(0.24, Math.min(0.76, 0.28 + (laneRank / Math.max(1, laneCount - 1)) * 0.44)),
  };
}
