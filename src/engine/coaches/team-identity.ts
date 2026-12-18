import { BALANCE } from '../../config/balance';
import type { CoachBase, CoachStyle } from '../../types/coach';
import type { TeamBase } from '../../types/team';

/**
 * Which line a club is built around. `TeamBase` has no tactical-identity
 * field, so it is derived from the three line ratings: the strongest line wins
 * once it leads the weakest by at least `IDENTITY_MARGIN`, otherwise the club
 * counts as balanced and no coach is a match or a mismatch for it.
 */
export type TeamLineIdentity = 'attack' | 'midfield' | 'defense' | 'balanced';

/** How far the strongest line has to lead the weakest before it counts as a lean. */
export const IDENTITY_MARGIN = 4;

export function deriveTeamIdentity(team: TeamBase): TeamLineIdentity {
  const { attack, midfield, defense } = team;
  const spread = Math.max(attack, midfield, defense) - Math.min(attack, midfield, defense);
  if (spread < IDENTITY_MARGIN) return 'balanced';
  if (midfield >= attack && midfield >= defense) return 'midfield';
  if (attack >= midfield && attack >= defense) return 'attack';
  return 'defense';
}

/**
 * Style → identity fit, in whole steps from -2 to +2. A coach whose style
 * serves the line the club is built around gets +2 (counter coaches serve both
 * ends of a transition side, so they get +1 there); a coach whose style points
 * the other way gets -2. A balanced coach, or a balanced club, is always 0.
 */
const STYLE_FIT: Record<CoachStyle, Record<TeamLineIdentity, number>> = {
  attacking: { attack: 2, midfield: -2, defense: -2, balanced: 0 },
  possession: { attack: -2, midfield: 2, defense: -2, balanced: 0 },
  defensive: { attack: -2, midfield: -2, defense: 2, balanced: 0 },
  counter: { attack: 1, midfield: -2, defense: 1, balanced: 0 },
  balanced: { attack: 0, midfield: 0, defense: 0, balanced: 0 },
};

/** Whole-step fit between a club's lean and one coach style. */
export function styleFitForIdentity(identity: TeamLineIdentity, style: CoachStyle): number {
  return STYLE_FIT[style][identity];
}

/** Whole-step fit between a club's lean and a coach's style; 0 without a coach. */
export function coachTeamFit(team: TeamBase, coach: CoachBase | null): number {
  if (!coach) return 0;
  return styleFitForIdentity(deriveTeamIdentity(team), coach.style);
}

/**
 * Every style that moves a club's lean, best fit first. Empty for a balanced
 * club, because no style is a match or a mismatch there.
 */
export function coachStylesByFit(identity: TeamLineIdentity): { style: CoachStyle; fit: number }[] {
  return (Object.keys(STYLE_FIT) as CoachStyle[])
    .map(style => ({ style, fit: STYLE_FIT[style][identity] }))
    .filter(entry => entry.fit !== 0)
    .sort((a, b) => b.fit - a.fit);
}

/**
 * Player-facing wording for one fit step. The effect is read from
 * `COACH_STYLE_FIT_EDGE` so the copy cannot drift away from the engine.
 */
export function describeCoachFit(fit: number): { label: string; effect: string } {
  const edge = (fit * BALANCE.COACH_STYLE_FIT_EDGE) / 2;
  const label = fit >= 2 ? '风格契合' : fit === 1 ? '部分契合' : fit <= -2 ? '风格错位' : '无加成';
  const effect = edge === 0 ? '攻防不变' : `攻防各 ${edge > 0 ? '+' : ''}${edge}`;
  return { label, effect };
}

export const TEAM_IDENTITY_LABELS: Record<TeamLineIdentity, string> = {
  attack: '进攻偏科',
  midfield: '中场偏科',
  defense: '防守偏科',
  balanced: '三条线均衡',
};
