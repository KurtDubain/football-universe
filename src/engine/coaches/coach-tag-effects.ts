import { BALANCE } from '../../config/balance';
import type { PlayerTag } from '../../types/player';
import { TAG_META } from '../players/tags';
import {
  coachTags,
  renewChanceWithTags,
  retirementAgeShift,
  trophyExitChanceWithTags,
  type TaggedSource,
} from './coach-tags';

/**
 * What a retired player's personality tags do once he is on the touchline.
 *
 * `coach-tags.ts` owns the three shift tables and keeps them private on
 * purpose, so nothing here restates a number. Each tag is fed back through the
 * exported functions against a probe baseline and the page reports the
 * difference: change a table entry and the copy on the coach page changes with
 * it, and `BALANCE.COACH_TAG_EFFECT_WEIGHT = 0` makes every tag read as inert
 * instead of silently lying about an effect that is switched off.
 */

/**
 * Probe baselines, picked to sit clear of both clamps (renew 0.05~0.95, trophy
 * exit 0.01~0.40) so a clamped result can never be mistaken for a smaller
 * shift. 0.5 and 0.08 are also the real-world midpoints: the renewal ladder
 * runs 0.25~0.85 and the trophy-exit base is a flat 8%.
 */
const RENEW_PROBE = 0.5;
const TROPHY_EXIT_PROBE = 0.08;

export interface CoachTagEffect {
  tag: PlayerTag;
  label: string;
  icon: string;
  color: string;
  /** Percentage points the tag adds to the renewal chance at contract expiry. */
  renewPoints: number;
  /** Percentage points the tag adds to the walk-away-after-a-major-trophy chance. */
  trophyExitPoints: number;
  /** Years added to the age fed into the retirement ramp; positive hangs up sooner. */
  retirementYears: number;
  /** One sentence per decision this tag actually moves; empty when it moves none. */
  lines: string[];
}

export interface CoachTagEffects {
  tags: CoachTagEffect[];
  /** The ablation switch is off, so no tag changes a decision right now. */
  disabled: boolean;
}

/** Percentage points, to one decimal, with float noise from the probe removed. */
function points(value: number): number {
  return Math.round(value * 1000) / 10;
}

function signedPoints(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const magnitude = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(1);
  return `${rounded > 0 ? '+' : '−'}${magnitude}`;
}

function effectLines(
  renewPoints: number,
  trophyExitPoints: number,
  retirementYears: number,
): string[] {
  const lines: string[] = [];
  if (renewPoints !== 0) {
    lines.push(`合同到期续约 ${signedPoints(renewPoints)} 个百分点（${renewPoints > 0 ? '更愿意留下' : '更容易离开'}）`);
  }
  if (trophyExitPoints !== 0) {
    lines.push(`夺冠后离任 ${signedPoints(trophyExitPoints)} 个百分点（${trophyExitPoints > 0 ? '更容易急流勇退' : '更可能留下来'}）`);
  }
  if (retirementYears !== 0) {
    const years = Math.round(Math.abs(retirementYears) * 10) / 10;
    lines.push(`退役节奏 ${retirementYears > 0 ? '提前' : '推后'} ${years} 年（只影响 60~72 岁这一段）`);
  }
  return lines;
}

export function describeCoachTagEffects(source: TaggedSource): CoachTagEffects {
  // Widened on purpose: BALANCE is a const object, so a direct `=== 0` on the
  // literal type would be flagged as a comparison that can never be true even
  // though the ablation switch is exactly what it is there to detect.
  const weight: number = BALANCE.COACH_TAG_EFFECT_WEIGHT;
  const disabled = weight === 0;
  const tags = coachTags(source).map((tag): CoachTagEffect => {
    const probe = { tags: [tag] };
    const renewPoints = points(renewChanceWithTags(RENEW_PROBE, probe) - RENEW_PROBE);
    const trophyExitPoints = points(trophyExitChanceWithTags(TROPHY_EXIT_PROBE, probe) - TROPHY_EXIT_PROBE);
    const retirementYears = Math.round(retirementAgeShift(probe) * 10) / 10;
    const meta = TAG_META[tag];
    return {
      tag,
      label: meta.label,
      icon: meta.icon,
      color: meta.color,
      renewPoints,
      trophyExitPoints,
      retirementYears,
      lines: effectLines(renewPoints, trophyExitPoints, retirementYears),
    };
  });
  return { tags, disabled };
}
