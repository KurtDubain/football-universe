import { describe, it, expect } from 'vitest';
import {
  generateFreshCoach,
  deriveCoachBuffsFromStyle,
  formatCandidateCoachId,
  formatFreshCoachId,
} from './coach-generator';
import type { CoachStyle } from '../../types/coach';
import { BALANCE } from '../../config/balance';
import { SeededRNG } from '../match/rng';

// ── 1. id formatting ─────────────────────────────────────

describe('formatCandidateCoachId', () => {
  it('prefixes uuid with c-from-player-', () => {
    expect(formatCandidateCoachId('p-42')).toBe('c-from-player-p-42');
    expect(formatCandidateCoachId('p-9999')).toBe('c-from-player-p-9999');
  });
});

describe('formatFreshCoachId', () => {
  it('prefixes counter with c-fresh-', () => {
    expect(formatFreshCoachId(0)).toBe('c-fresh-0');
    expect(formatFreshCoachId(123)).toBe('c-fresh-123');
  });
});

// ── 2. generateFreshCoach basic shape ─────────────────────

describe('generateFreshCoach — basic shape', () => {
  it('age in [35, 50]', () => {
    for (let s = 0; s < 50; s++) {
      const { coach } = generateFreshCoach(s, new SeededRNG(s + 1));
      expect(coach.age).toBeGreaterThanOrEqual(35);
      expect(coach.age).toBeLessThanOrEqual(50);
    }
  });

  it('rating in [50, 75]', () => {
    for (let s = 0; s < 50; s++) {
      const { coach } = generateFreshCoach(s, new SeededRNG(s + 100));
      expect(coach.rating).toBeGreaterThanOrEqual(50);
      expect(coach.rating).toBeLessThanOrEqual(75);
    }
  });

  it('uses one of the 5 styles', () => {
    const validStyles: CoachStyle[] = ['attacking', 'defensive', 'balanced', 'possession', 'counter'];
    for (let s = 0; s < 50; s++) {
      const { coach } = generateFreshCoach(s, new SeededRNG(s + 200));
      expect(validStyles).toContain(coach.style);
    }
  });

  it('id matches counter via formatFreshCoachId', () => {
    for (const c of [0, 1, 7, 99]) {
      const { coach } = generateFreshCoach(c, new SeededRNG(42));
      expect(coach.id).toBe(formatFreshCoachId(c));
    }
  });

  it('bumps the counter exactly by 1', () => {
    const { nextCounter } = generateFreshCoach(5, new SeededRNG(1));
    expect(nextCounter).toBe(6);
  });

  it('name has the surname-firstname pattern with middle dot', () => {
    const { coach } = generateFreshCoach(0, new SeededRNG(99));
    expect(coach.name).toContain('·');
    // Length sanity — short flavor names trip 4-8 chars typically
    expect(coach.name.length).toBeGreaterThan(2);
    expect(coach.name.length).toBeLessThan(20);
  });

  it('produces different but coherent coaches across seeds', () => {
    const a = generateFreshCoach(0, new SeededRNG(1));
    const b = generateFreshCoach(0, new SeededRNG(2));
    // Different seed → almost certainly different name OR style OR rating
    const sameAll =
      a.coach.name === b.coach.name &&
      a.coach.style === b.coach.style &&
      a.coach.rating === b.coach.rating &&
      a.coach.age === b.coach.age;
    expect(sameAll).toBe(false);
  });

  it('determinism: same seed + counter → same coach', () => {
    const a = generateFreshCoach(7, new SeededRNG(42));
    const b = generateFreshCoach(7, new SeededRNG(42));
    expect(a.coach).toEqual(b.coach);
  });
});

// ── 3. style-specific buff distribution ──────────────────

describe('deriveCoachBuffsFromStyle — style profiles', () => {
  it('attacking: attackBuff > defenseBuff (positive offense bias)', () => {
    let totalAttack = 0;
    let totalDefense = 0;
    const N = 80;
    for (let s = 0; s < N; s++) {
      const buffs = deriveCoachBuffsFromStyle('attacking', new SeededRNG(s));
      totalAttack += buffs.attackBuff;
      totalDefense += buffs.defenseBuff;
    }
    expect(totalAttack / N).toBeGreaterThan(2);
    expect(totalDefense / N).toBeLessThan(0); // negative on average
  });

  it('defensive: defenseBuff > attackBuff', () => {
    let totalAttack = 0;
    let totalDefense = 0;
    const N = 80;
    for (let s = 0; s < N; s++) {
      const buffs = deriveCoachBuffsFromStyle('defensive', new SeededRNG(s + 1000));
      totalAttack += buffs.attackBuff;
      totalDefense += buffs.defenseBuff;
    }
    expect(totalDefense / N).toBeGreaterThan(2);
    expect(totalAttack / N).toBeLessThan(0);
  });

  it('balanced: both attackBuff and defenseBuff are mildly positive', () => {
    let totalAttack = 0;
    let totalDefense = 0;
    const N = 80;
    for (let s = 0; s < N; s++) {
      const buffs = deriveCoachBuffsFromStyle('balanced', new SeededRNG(s + 2000));
      totalAttack += buffs.attackBuff;
      totalDefense += buffs.defenseBuff;
    }
    const avgAtk = totalAttack / N;
    const avgDef = totalDefense / N;
    expect(avgAtk).toBeGreaterThan(0.5);
    expect(avgAtk).toBeLessThan(3);
    expect(avgDef).toBeGreaterThan(0.5);
    expect(avgDef).toBeLessThan(3);
  });

  it('every style gets a league fit, and possession leads on it', () => {
    const N = 80;
    const means: Record<string, number> = {};
    for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[]) {
      let total = 0;
      for (let s = 0; s < N; s++) {
        const buffs = deriveCoachBuffsFromStyle(style, new SeededRNG(s + 3000));
        expect(buffs.leagueBuff).toBeGreaterThanOrEqual(2);
        expect(buffs.leagueBuff).toBeLessThanOrEqual(10);
        total += buffs.leagueBuff;
      }
      means[style] = total / N;
    }
    const others = ['attacking', 'defensive', 'balanced', 'counter'].map(s => means[s]);
    expect(means.possession).toBeGreaterThan(Math.max(...others));
  });

  it('every style gets a cup fit, and counter leads on it', () => {
    const N = 80;
    const means: Record<string, number> = {};
    for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[]) {
      let total = 0;
      for (let s = 0; s < N; s++) {
        const buffs = deriveCoachBuffsFromStyle(style, new SeededRNG(s + 4000));
        expect(buffs.cupBuff).toBeGreaterThanOrEqual(2);
        expect(buffs.cupBuff).toBeLessThanOrEqual(10);
        total += buffs.cupBuff;
      }
      means[style] = total / N;
    }
    const others = ['attacking', 'defensive', 'balanced', 'possession'].map(s => means[s]);
    expect(means.counter).toBeGreaterThan(Math.max(...others));
  });

  it('matches the seeded roster instead of decaying to zero', () => {
    // The seeded coaches sit at a median of 5 for both fits; a freshly rolled
    // coach used to land at 0 for three of the five styles.
    const N = 400;
    const league: number[] = [];
    const cup: number[] = [];
    for (let s = 0; s < N; s++) {
      const style = (['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[])[s % 5];
      const buffs = deriveCoachBuffsFromStyle(style, new SeededRNG(s + 7000));
      league.push(buffs.leagueBuff);
      cup.push(buffs.cupBuff);
    }
    const average = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
    expect(average(league)).toBeGreaterThan(4.5);
    expect(average(league)).toBeLessThan(6);
    expect(average(cup)).toBeGreaterThan(4);
    expect(average(cup)).toBeLessThan(5.5);
  });

  it('pressureResistance always in [40, 75]', () => {
    for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[]) {
      for (let s = 0; s < 30; s++) {
        const buffs = deriveCoachBuffsFromStyle(style, new SeededRNG(s + 5000));
        expect(buffs.pressureResistance).toBeGreaterThanOrEqual(40);
        expect(buffs.pressureResistance).toBeLessThanOrEqual(75);
      }
    }
  });
});

// ── 4. Determinism ────────────────────────────────────────

describe('deriveCoachBuffsFromStyle — determinism', () => {
  it('same seed → same buffs', () => {
    const a = deriveCoachBuffsFromStyle('attacking', new SeededRNG(2024));
    const b = deriveCoachBuffsFromStyle('attacking', new SeededRNG(2024));
    expect(a).toEqual(b);
  });
});

// ── 5. Legacy fidelity ────────────────────────────────────

/** The v4.91.0 generator, verbatim — the ablation baseline has to match it. */
function legacyBuffs(style: CoachStyle, rng: SeededRNG) {
  let attackBuff = 0;
  let defenseBuff = 0;
  const moraleBuff = rng.nextInt(2, 6);
  let leagueBuff = 0;
  let cupBuff = 0;
  const pressureResistance = rng.nextInt(40, 75);
  let riskBias = 0;
  const stabilityBuff = rng.nextInt(0, 5);
  switch (style) {
    case 'attacking':
      attackBuff = rng.nextInt(3, 6);
      defenseBuff = rng.nextInt(-2, 0);
      riskBias = rng.nextInt(2, 6);
      break;
    case 'defensive':
      defenseBuff = rng.nextInt(3, 6);
      attackBuff = rng.nextInt(-2, 0);
      riskBias = rng.nextInt(-6, -2);
      break;
    case 'balanced':
      attackBuff = rng.nextInt(1, 3);
      defenseBuff = rng.nextInt(1, 3);
      riskBias = rng.nextInt(-1, 1);
      break;
    case 'possession':
      attackBuff = rng.nextInt(1, 3);
      defenseBuff = rng.nextInt(0, 2);
      leagueBuff = rng.nextInt(1, 2);
      riskBias = rng.nextInt(0, 2);
      break;
    case 'counter':
      attackBuff = rng.nextInt(2, 4);
      defenseBuff = rng.nextInt(0, 2);
      cupBuff = rng.nextInt(1, 2);
      riskBias = rng.nextInt(1, 3);
      break;
  }
  return {
    attackBuff,
    defenseBuff,
    moraleBuff,
    leagueBuff,
    cupBuff,
    pressureResistance,
    riskBias,
    stabilityBuff,
  };
}

describe('deriveCoachBuffsFromStyle — legacy ranges', () => {
  const balance = BALANCE as unknown as Record<string, unknown>;

  it('reproduces v4.91.0 buffs and RNG stream when both ranges are [0, 0]', () => {
    const originalLeague = balance.COACH_LEAGUE_BUFF_RANGE;
    const originalCup = balance.COACH_CUP_BUFF_RANGE;
    balance.COACH_LEAGUE_BUFF_RANGE = [0, 0];
    balance.COACH_CUP_BUFF_RANGE = [0, 0];
    try {
      for (const style of ['attacking', 'defensive', 'balanced', 'possession', 'counter'] as CoachStyle[]) {
        const nextRng = new SeededRNG(4242);
        const legacyRng = new SeededRNG(4242);
        expect(deriveCoachBuffsFromStyle(style, nextRng)).toEqual(legacyBuffs(style, legacyRng));
        // Same number of random draws consumed, so a whole simulated world
        // stays byte-identical when the ranges are switched back.
        expect(nextRng.getState()).toBe(legacyRng.getState());
      }
    } finally {
      balance.COACH_LEAGUE_BUFF_RANGE = originalLeague;
      balance.COACH_CUP_BUFF_RANGE = originalCup;
    }
  });
});
