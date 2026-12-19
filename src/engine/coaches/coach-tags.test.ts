import { describe, it, expect, afterEach } from 'vitest';
import { BALANCE } from '../../config/balance';
import {
  coachTags,
  renewChanceWithTags,
  trophyExitChanceWithTags,
  retirementAgeShift,
} from './coach-tags';
import { retireChance, COACH_HARD_AGE_CAP } from './coach-retirement';
import type { PlayerTag } from '../../types/player';

/**
 * D11 — inherited playing tags. Every assertion here is about probabilities
 * only: nothing in this module may touch rating, buffs or tactics.
 */

/** The renewal ladder season-end computes before tags are applied. */
const LADDER = [0.85, 0.70, 0.45, 0.25] as const;

/** Playing tags that describe a body or a matchday temperament, not a career. */
const INERT: PlayerTag[] = ['iron', 'glass', 'clutch', 'hothead', 'gentleman', 'solo'];

type MutableBalance = Record<string, unknown>;
const balance = BALANCE as unknown as MutableBalance;
const ORIGINAL_WEIGHT = BALANCE.COACH_TAG_EFFECT_WEIGHT;

afterEach(() => {
  balance.COACH_TAG_EFFECT_WEIGHT = ORIGINAL_WEIGHT;
});

// ── 1. Reading tags off a coach / candidate ─────────────────────

describe('coachTags', () => {
  it('returns an empty list for a legacy coach with no tags field', () => {
    expect(coachTags(undefined)).toEqual([]);
    expect(coachTags(null)).toEqual([]);
    expect(coachTags({})).toEqual([]);
    expect(coachTags({ tags: undefined })).toEqual([]);
    expect(coachTags({ tags: [] })).toEqual([]);
  });

  it('returns the tags that are present', () => {
    expect(coachTags({ tags: ['loyal'] })).toEqual(['loyal']);
    expect(coachTags({ tags: ['wanderer', 'ambitious'] })).toEqual(['wanderer', 'ambitious']);
  });
});

// ── 2. Contract renewal ─────────────────────────────────────────

describe('renewChanceWithTags', () => {
  it('leaves the ladder untouched for an untagged coach', () => {
    for (const base of LADDER) {
      expect(renewChanceWithTags(base, {})).toBe(base);
      expect(renewChanceWithTags(base, { tags: [] })).toBe(base);
      expect(renewChanceWithTags(base, undefined)).toBe(base);
    }
  });

  it('loyal and leader stay, mercenary / wanderer / ambitious look elsewhere', () => {
    expect(renewChanceWithTags(0.45, { tags: ['loyal'] })).toBeCloseTo(0.55, 10);
    expect(renewChanceWithTags(0.45, { tags: ['leader'] })).toBeCloseTo(0.50, 10);
    expect(renewChanceWithTags(0.45, { tags: ['mercenary'] })).toBeCloseTo(0.33, 10);
    expect(renewChanceWithTags(0.45, { tags: ['wanderer'] })).toBeCloseTo(0.37, 10);
    expect(renewChanceWithTags(0.45, { tags: ['ambitious'] })).toBeCloseTo(0.40, 10);
  });

  it('composes additively across two tags', () => {
    expect(renewChanceWithTags(0.45, { tags: ['loyal', 'leader'] })).toBeCloseTo(0.60, 10);
    expect(renewChanceWithTags(0.45, { tags: ['mercenary', 'wanderer'] })).toBeCloseTo(0.25, 10);
  });

  it('ignores the six playing tags that never reach the touchline', () => {
    for (const base of LADDER) {
      expect(renewChanceWithTags(base, { tags: INERT })).toBe(base);
    }
  });

  it('clamps to [0.05, 0.95] — a tag tilts a decision, never decides it', () => {
    // Synthetic stacks: real players roll at most two tags and the mutex table
    // keeps the extremes apart, so these only exist to pin the clamp.
    expect(renewChanceWithTags(0.85, { tags: ['loyal', 'leader'] })).toBe(0.95);
    expect(renewChanceWithTags(0.25, { tags: ['mercenary', 'wanderer', 'ambitious'] })).toBe(0.05);
  });
});

// ── 3. Walking away after a trophy ──────────────────────────────

describe('trophyExitChanceWithTags', () => {
  it('keeps the flat 8% for an untagged coach', () => {
    expect(trophyExitChanceWithTags(0.08, {})).toBe(0.08);
    expect(trophyExitChanceWithTags(0.08, { tags: INERT })).toBe(0.08);
  });

  it('loyal stays for the parade, wanderer and ambitious take the exit', () => {
    expect(trophyExitChanceWithTags(0.08, { tags: ['loyal'] })).toBeCloseTo(0.05, 10);
    expect(trophyExitChanceWithTags(0.08, { tags: ['wanderer'] })).toBeCloseTo(0.12, 10);
    expect(trophyExitChanceWithTags(0.08, { tags: ['ambitious'] })).toBeCloseTo(0.11, 10);
  });

  it('clamps to [0.01, 0.40] so the exit stays a rarity', () => {
    const restless = Array.from({ length: 10 }, () => 'wanderer' as PlayerTag);
    const devoted = Array.from({ length: 10 }, () => 'loyal' as PlayerTag);
    expect(trophyExitChanceWithTags(0.08, { tags: restless })).toBe(0.40);
    expect(trophyExitChanceWithTags(0.08, { tags: devoted })).toBe(0.01);
  });
});

// ── 4. Retirement ramp ──────────────────────────────────────────

describe('retirementAgeShift', () => {
  it('is zero without tags and for the inert tags', () => {
    expect(retirementAgeShift({})).toBe(0);
    expect(retirementAgeShift({ tags: [] })).toBe(0);
    expect(retirementAgeShift({ tags: INERT })).toBe(0);
    expect(retirementAgeShift({ tags: ['loyal', 'mercenary'] })).toBe(0);
  });

  it('early_peak hangs up two years sooner, late_bloomer two years later', () => {
    // Positive shift = older on the retirement ramp.
    expect(retirementAgeShift({ tags: ['early_peak'] })).toBe(2);
    expect(retirementAgeShift({ tags: ['late_bloomer'] })).toBe(-2);
  });
});

describe('retireChance with inherited tags', () => {
  it('is identical to the two-argument form without tags', () => {
    for (const age of [59, 60, 65, 70, 71, 72, 80]) {
      for (const rating of [50, 70, 80, 95]) {
        expect(retireChance(age, rating, [])).toBe(retireChance(age, rating));
        expect(retireChance(age, rating, INERT)).toBe(retireChance(age, rating));
      }
    }
  });

  it('bends the ramp: early_peak up, late_bloomer down', () => {
    // (65 + 2 - 60) / 12 = 0.5833 and (65 - 2 - 60) / 12 = 0.25
    expect(retireChance(65, 70, ['early_peak'])).toBeCloseTo(0.5833, 3);
    expect(retireChance(65, 70, ['late_bloomer'])).toBeCloseTo(0.25, 10);
  });

  it('keeps the real age as the floor and the hard cap', () => {
    // No tag may retire a 59-year-old…
    expect(retireChance(59, 50, ['early_peak'])).toBe(0);
    expect(retireChance(COACH_HARD_AGE_CAP - 13, 50, ['early_peak'])).toBe(0);
    // …nor keep a 72-year-old in post.
    expect(retireChance(COACH_HARD_AGE_CAP, 50, ['late_bloomer'])).toBe(1.0);
    expect(retireChance(COACH_HARD_AGE_CAP, 95, ['late_bloomer'])).toBe(1.0);
  });

  it('still applies the rating bonus and both clamps', () => {
    // 0.25 - (95 - 80) / 100 = 0.10
    expect(retireChance(65, 95, ['late_bloomer'])).toBeCloseTo(0.10, 10);
    // Clamped at the floor: negative base.
    expect(retireChance(60, 99, ['late_bloomer'])).toBe(0);
    // Clamped at the ceiling: (71 + 2 - 60) / 12 = 1.08 → 0.95.
    expect(retireChance(71, 50, ['early_peak'])).toBe(0.95);
  });
});

// ── 5. The ablation contract ────────────────────────────────────

describe('COACH_TAG_EFFECT_WEIGHT = 0 reproduces the pre-D11 world', () => {
  it('every tag offset collapses to exactly the untagged value', () => {
    balance.COACH_TAG_EFFECT_WEIGHT = 0;
    const tagged = { tags: ['loyal', 'leader'] as PlayerTag[] };
    const restless = { tags: ['mercenary', 'wanderer'] as PlayerTag[] };

    for (const base of LADDER) {
      expect(renewChanceWithTags(base, tagged)).toBe(base);
      expect(renewChanceWithTags(base, restless)).toBe(base);
    }
    expect(trophyExitChanceWithTags(0.08, tagged)).toBe(0.08);
    expect(trophyExitChanceWithTags(0.08, restless)).toBe(0.08);
    expect(retirementAgeShift({ tags: ['early_peak'] })).toBe(0);
    expect(retirementAgeShift({ tags: ['late_bloomer'] })).toBe(0);
    expect(retireChance(65, 70, ['early_peak'])).toBe(retireChance(65, 70));
    expect(retireChance(65, 70, ['late_bloomer'])).toBe(retireChance(65, 70));
  });
});
