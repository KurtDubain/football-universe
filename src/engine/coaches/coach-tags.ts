import { BALANCE } from '../../config/balance';
import type { PlayerTag } from '../../types/player';

/**
 * D11 — playing personality tags that follow a retired star onto the touchline.
 *
 * A coach promoted from the candidate pool keeps the tags he played with. They
 * are deliberately narrow: three career decisions and nothing else.
 *
 *   续约      contract expiry — does he sign again?
 *   功成身退  after a major trophy — does he walk away at the top?
 *   退役      the retirement ramp between 60 and 72
 *
 * Rating, buffs, style fit, tactics and the match model never read a tag, so a
 * tagged coach is exactly as good a coach as an untagged one — he just makes
 * different career choices.
 *
 * Every function here is pure and adds no RNG draw: the caller keeps rolling
 * the same single number it rolled before and only the threshold it compares
 * against moves. `BALANCE.COACH_TAG_EFFECT_WEIGHT = 0` therefore reproduces the
 * pre-D11 world draw for draw, which is what the ablation probe checks.
 */

/**
 * The three shift tables.
 *
 * They live here rather than in BALANCE on purpose: BALANCE is carried by the
 * first-screen JS graph, which has 69 bytes of headroom, and three more object
 * literals inside it measured 244 bytes — over the line. The ablation weight
 * stays in BALANCE (`COACH_TAG_EFFECT_WEIGHT`), so the switch is still one
 * constant away.
 */
const RENEW_SHIFT: Partial<Record<PlayerTag, number>> = {
  loyal: 0.10,
  leader: 0.05,
  mercenary: -0.12,
  wanderer: -0.08,
  ambitious: -0.05,
};

/** Shift on the flat 8% "walk away after a major trophy" chance. */
const TROPHY_EXIT_SHIFT: Partial<Record<PlayerTag, number>> = {
  loyal: -0.03,
  wanderer: 0.04,
  ambitious: 0.03,
};

/**
 * Years added to the age fed into the retirement ramp. The real age still
 * decides the 60 floor and the 72 hard cap.
 */
const RETIREMENT_AGE_SHIFT: Partial<Record<PlayerTag, number>> = {
  early_peak: 2,
  late_bloomer: -2,
};

/** Anything that may carry inherited tags: a coach, a pool candidate, or nothing. */
export type TaggedSource = { tags?: readonly PlayerTag[] } | null | undefined;

/**
 * The tags on a coach or candidate, normalised to an array.
 *
 * Legacy saves, seeded coaches and freshly generated coaches all land here
 * with no field at all; they must behave exactly as they did before v4.94.0.
 */
export function coachTags(source: TaggedSource): readonly PlayerTag[] {
  const tags = source?.tags;
  return Array.isArray(tags) ? tags : [];
}

/**
 * Weighted sum of the table's entries for the tags actually present, times the
 * ablation weight. `|| 0` folds a zeroed weight on a negative entry back to +0
 * — numerically identical, but it keeps `Object.is` comparisons honest.
 */
function shiftFor(
  table: Partial<Record<PlayerTag, number>>,
  source: TaggedSource,
): number {
  let sum = 0;
  for (const tag of coachTags(source)) sum += table[tag] ?? 0;
  return sum * BALANCE.COACH_TAG_EFFECT_WEIGHT || 0;
}

/**
 * Renewal chance at contract expiry, given the ladder value the caller already
 * computed from the club's finish. `loyal` and `leader` stay, `mercenary`,
 * `wanderer` and `ambitious` look for something better.
 *
 * Clamped to [0.05, 0.95] so a tag can tilt a decision without ever making it
 * certain; the untagged ladder (0.25~0.85) is untouched by the clamp.
 */
export function renewChanceWithTags(baseChance: number, source: TaggedSource): number {
  const shift = shiftFor(RENEW_SHIFT, source);
  return Math.max(0.05, Math.min(0.95, baseChance + shift));
}

/**
 * Chance that an elite coach who just won a major trophy walks away. `loyal`
 * stays for the parade, `wanderer` and `ambitious` take the exit.
 *
 * Clamped to [0.01, 0.40]: the base 8% stays a rarity even for the most
 * footloose coach in the world.
 */
export function trophyExitChanceWithTags(baseChance: number, source: TaggedSource): number {
  const shift = shiftFor(TROPHY_EXIT_SHIFT, source);
  return Math.max(0.01, Math.min(0.40, baseChance + shift));
}

/**
 * Years added to the age fed into the retirement ramp, so a positive shift
 * makes the coach hang up sooner: `early_peak` (he burned bright early) retires
 * a little earlier, `late_bloomer` a little later. They are mutually exclusive
 * on a player, so at most one applies.
 *
 * The caller keeps using the REAL age for the 60 floor and the 72 hard cap —
 * this shift only bends the ramp in between, so no tag can retire a 55-year-old
 * or keep a 73-year-old in post.
 */
export function retirementAgeShift(source: TaggedSource): number {
  return shiftFor(RETIREMENT_AGE_SHIFT, source);
}
