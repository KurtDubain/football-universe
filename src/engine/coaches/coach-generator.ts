import { namePools } from '../../edition/preset';
const { COACH_FIRST_NAMES, COACH_SURNAMES } = namePools;
import { CoachBase, CoachStyle } from '../../types/coach';
import { BALANCE } from '../../config/balance';
import { SeededRNG } from '../match/rng';
import { derivePreferredFormation } from './tactics';

/**
 * Format the canonical id for a coach who originated from the candidate
 * pool. The pool stores the player's uuid (e.g. `p-42`) — the resulting
 * coach uses `c-from-player-p-42` so /coach/:id stays distinct from the
 * /player/:uuid route AND it's trivial to detect "this coach used to be
 * a player" by the prefix.
 */
export function formatCandidateCoachId(playerUuid: string): string {
  return `c-from-player-${playerUuid}`;
}

/**
 * Format the canonical id for a freshly-spawned coach. Counter-driven so
 * collisions are impossible across a single save's lifetime.
 */
export function formatFreshCoachId(counter: number): string {
  return `c-fresh-${counter}`;
}

/**
 * Roll an inclusive range, skipping the RNG entirely when the range is a
 * single point. The skip is what lets the ablation baseline reproduce the
 * pre-4.92.0 numbers exactly: with both competition ranges set to [0, 0] the
 * generator consumes the same random numbers in the same order as before.
 */
function rollRange(rng: SeededRNG, range: readonly [number, number]): number {
  const [min, max] = range;
  return max > min ? rng.nextInt(min, max) : min;
}

/**
 * Style → buff distribution. Mirrors the loose tier groupings in the
 * seeded coaches config (attacking has high attack + low defense, etc).
 * Buff numbers are rolled fresh each call so two coaches sharing a style
 * still differ in their exact stat lines.
 *
 * Attack, defence and morale come from `BALANCE` ranges that sit on the
 * seeded roster's per-style medians. Before v4.93.0 they were hard-coded and
 * far lower — 2.1 attack / 1.5 defence averaged across the five styles
 * against the seeded 6.4 / 4.9, and morale capped at 6 against 10 — so a long
 * save decayed into a world where the coaches in post carried almost no edge.
 *
 * Competition fit is rolled for every style from the shared ranges in
 * `BALANCE`, with the specialist style adding its bonus on top: possession
 * coaches lean towards the league, counter coaches towards the cups. Before
 * v4.92.0 only those two styles got a number at all (1~2), which let the
 * whole roster decay to zero competition fit over a long save.
 *
 * The output is a complete CoachBase minus id/name/age/rating/style — the
 * caller fills those in (the candidate-pool path uses a known peakRating;
 * the fresh path rolls its own).
 */
export function deriveCoachBuffsFromStyle(
  style: CoachStyle,
  rng: SeededRNG,
): {
  attackBuff: number;
  defenseBuff: number;
  moraleBuff: number;
  leagueBuff: number;
  cupBuff: number;
  pressureResistance: number;
  riskBias: number;
  stabilityBuff: number;
} {
  const styleRanges = BALANCE.COACH_STYLE_BUFF_RANGES[style];

  // Common defaults.
  let attackBuff = 0;
  let defenseBuff = 0;
  const moraleBuff = rollRange(rng, BALANCE.COACH_MORALE_BUFF_RANGE);
  let leagueBonus = 0;
  let cupBonus = 0;
  const pressureResistance = rng.nextInt(40, 75);
  let riskBias = 0;
  const stabilityBuff = rng.nextInt(0, 5);

  switch (style) {
    case 'attacking':
      attackBuff = rollRange(rng, styleRanges.attack);
      defenseBuff = rollRange(rng, styleRanges.defense);
      riskBias = rng.nextInt(2, 6);
      break;
    case 'defensive':
      // Defence first: that is the order the v4.91.0 generator rolled in, and
      // the ablation baseline depends on the draw sequence staying put.
      defenseBuff = rollRange(rng, styleRanges.defense);
      attackBuff = rollRange(rng, styleRanges.attack);
      riskBias = rng.nextInt(-6, -2);
      break;
    case 'balanced':
      attackBuff = rollRange(rng, styleRanges.attack);
      defenseBuff = rollRange(rng, styleRanges.defense);
      riskBias = rng.nextInt(-1, 1);
      break;
    case 'possession':
      attackBuff = rollRange(rng, styleRanges.attack);
      defenseBuff = rollRange(rng, styleRanges.defense);
      leagueBonus = rollRange(rng, BALANCE.COACH_STYLE_COMPETITION_BONUS);
      riskBias = rng.nextInt(0, 2);
      break;
    case 'counter':
      attackBuff = rollRange(rng, styleRanges.attack);
      defenseBuff = rollRange(rng, styleRanges.defense);
      cupBonus = rollRange(rng, BALANCE.COACH_STYLE_COMPETITION_BONUS);
      riskBias = rng.nextInt(1, 3);
      break;
  }

  return {
    attackBuff,
    defenseBuff,
    moraleBuff,
    // Rolled after the style switch so the specialist bonus keeps the exact
    // random-number position it had before the shared ranges existed.
    leagueBuff: leagueBonus + rollRange(rng, BALANCE.COACH_LEAGUE_BUFF_RANGE),
    cupBuff: cupBonus + rollRange(rng, BALANCE.COACH_CUP_BUFF_RANGE),
    pressureResistance,
    riskBias,
    stabilityBuff,
  };
}

/** All five tactical styles — exposed for tests / validation. */
const ALL_STYLES: CoachStyle[] = ['attacking', 'defensive', 'balanced', 'possession', 'counter'];

/**
 * Generate a freshly-spawned coach. Used by the replacement engine when
 * the candidate pool is empty (or the 50/50 fresh path was chosen).
 *
 * - Name: random first-name + surname, joined with `·` so it visually
 *   reads as a Western pseudo-name (e.g. `布兰科·卡洛`).
 * - Style: uniform-random across all 5 styles.
 * - Rating: 50-75 (bias towards mid-tier — fresh coaches haven't proved
 *   anything yet; the elite rating tier is reserved for star-player
 *   conversions).
 * - Age: 35-50.
 * - Buffs: derived from style via `deriveCoachBuffsFromStyle`.
 *
 * The id is built from `counter` (caller passes `world.nextCoachIdCounter`
 * and bumps it).
 */
export function generateFreshCoach(
  counter: number,
  rng: SeededRNG,
): { coach: CoachBase; nextCounter: number } {
  const style = ALL_STYLES[rng.nextInt(0, ALL_STYLES.length - 1)];
  const rating = rng.nextInt(50, 75);
  const age = rng.nextInt(35, 50);
  const firstName = rng.pick(COACH_FIRST_NAMES as readonly string[] as string[]);
  const surname = rng.pick(COACH_SURNAMES as readonly string[] as string[]);
  // Surname-first ordering matches the reading flow used elsewhere (e.g.
  // 路易斯·恩里克 in defaultCoaches).
  const name = `${surname}·${firstName}`;
  const buffs = deriveCoachBuffsFromStyle(style, rng);

  const coach: CoachBase = {
    id: formatFreshCoachId(counter),
    name,
    rating,
    style,
    attackBuff: buffs.attackBuff,
    defenseBuff: buffs.defenseBuff,
    moraleBuff: buffs.moraleBuff,
    leagueBuff: buffs.leagueBuff,
    cupBuff: buffs.cupBuff,
    pressureResistance: buffs.pressureResistance,
    riskBias: buffs.riskBias,
    stabilityBuff: buffs.stabilityBuff,
    age,
  };
  coach.preferredFormation = derivePreferredFormation(coach);

  return { coach, nextCounter: counter + 1 };
}
